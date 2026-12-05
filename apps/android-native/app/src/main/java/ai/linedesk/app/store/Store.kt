package ai.linedesk.app.store

import ai.linedesk.app.api.ApiClient
import ai.linedesk.app.api.ApiError
import ai.linedesk.app.api.Auth
import ai.linedesk.app.api.PendingSession
import ai.linedesk.app.api.SessionUser
import ai.linedesk.app.api.ShapeStream
import ai.linedesk.app.api.Timestamp
import ai.linedesk.app.api.Vault
import ai.linedesk.app.api.arr
import ai.linedesk.app.api.bool
import ai.linedesk.app.api.get
import ai.linedesk.app.api.instant
import ai.linedesk.app.api.json
import ai.linedesk.app.api.jsonOf
import ai.linedesk.app.api.str
import ai.linedesk.app.api.string
import ai.linedesk.app.model.Booking
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.Contact
import ai.linedesk.app.model.Me
import ai.linedesk.app.model.Segment
import ai.linedesk.app.model.Workspace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.util.UUID

enum class Phase { Starting, SignedOut, NoWorkspace, Ready }

/** Everything the screens show. One immutable value: the screens read it from [Store.state]. */
data class AppState(
    val phase: Phase = Phase.Starting,
    val user: SessionUser? = null,
    val me: Me? = null,
    val calls: List<Call> = emptyList(),
    val contacts: Map<String, Contact> = emptyMap(),
    val segments: Map<String, List<Segment>> = emptyMap(),
    val bookings: List<Booking> = emptyList(),
    /** Assistant names by id. */
    val assistants: Map<String, String> = emptyMap(),
    /** The workspace's first assistant: its name is "Maya" in "Handled by Maya". */
    val mainAssistant: String? = null,
    /** The first full read of the calls is in (the inbox shows a spinner until then). */
    val loaded: Boolean = false,
    /** The server cannot be reached right now: the screens say so and the writes wait in the outbox. */
    val offline: Boolean = false,
    /** Writes waiting in the outbox. */
    val waiting: Int = 0,
    /** A refused action or a failed step; the screen shows it once. */
    val notice: ApiError? = null,
    /** A call a tapped notification or link asks to open. */
    val openCallId: String? = null,
) {
    val workspaceName get() = me?.workspace?.name ?: ""
    val canWrite get() = me?.permissions?.contains("call:write") ?: false
    val canEditContacts get() = me?.permissions?.contains("contact:write") ?: false

    fun assistantName(call: Call? = null): String? =
        call?.assistantId?.let(assistants::get) ?: mainAssistant?.let(assistants::get)

    fun contact(call: Call): Contact? = call.contactId?.let(contacts::get)

    fun call(id: String): Call? = calls.firstOrNull { it.id == id }
}

/** A sign-out to send when the server answers again: the old session and the push token it registered. */
data class PendingSignOut(val session: PendingSession, val pushToken: String?)

/** Push registration with the server (store/Push.kt); absent in tests. */
interface PushBridge {
    suspend fun registerAgain(api: ApiClient)

    /**
     * Signed out: stop pushes on this phone now (on a sign-out always, else when push was on); returns the token the
     * server registered, if any.
     */
    fun release(always: Boolean): String?
}

/**
 * Keeps [state] up to date from the server: who is signed in, their workspace, and the synced tables (calls,
 * contacts, transcripts, bookings, assistants). Reads come through read sync; writes go only through the action
 * registry, shown here at once with the same change the action's `patch` makes on the server, and kept in a persistent
 * [Outbox] until the server has them (core rules 1-3).
 */
class Store(
    val api: ApiClient,
    val auth: Auth,
    private val vault: Vault,
    private val outbox: Outbox,
    private val scope: CoroutineScope,
    var push: PushBridge? = null,
    /** False in tests: read once, no long poll. */
    private val follow: Boolean = true,
    /** The session ended or the server changed: the app clears the web view's data (security review M2). */
    private val onSessionEnd: () -> Unit = {},
    /** The LiveKit SDK for Listen / Take over; null in tests that do not need it. */
    liveRooms: LiveRooms? = null,
    /** A live call started or ended (the app runs its foreground service). */
    onLive: (LiveState) -> Unit = {},
) {
    /** Listen / Take over on a live call: one session for the whole app. */
    val live = LiveCall(api, scope, liveRooms, onLive)

    private val _state = MutableStateFlow(AppState())
    val state: StateFlow<AppState> = _state.asStateFlow()

    private val streams = listOf("calls", "contacts", "assistants", "bookings", "transcript_segments").map(::ShapeStream)
    private val jobs = mutableListOf<Job>()
    private var synced: List<Call> = emptyList()
    private var syncedContacts: List<Contact> = emptyList()
    private var entries: List<OutboxEntry> = outbox.load()

    /** Writes the server confirmed, kept over the synced rows until read sync surely brings them back. */
    private val sent = mutableMapOf<String, Pair<OutboxEntry, Instant>>()
    private val flushing = Mutex()

    // Session

    /** At launch and after a sign-in: who is signed in, which workspace, then the tables. */
    suspend fun start() {
        if (pendingSignOuts.isNotEmpty()) finishSignOuts()
        if (!api.hasSession) return signedOut()
        try {
            val user = auth.currentUser() ?: return signedOut()
            var me = Me.from(api.getJson("/v1/me"))
            if (me.workspace == null) {
                me.workspaces.firstOrNull { !it.disabled }?.let {
                    auth.setActiveWorkspace(it.id)
                    me = Me.from(api.getJson("/v1/me"))
                }
            }
            remember(user, me)
            val workspace = me.workspace
            if (workspace == null) {
                _state.update { it.copy(phase = Phase.NoWorkspace, user = user, me = me) }
                return
            }
            api.workspaceId = workspace.id
            _state.update { it.copy(phase = Phase.Ready, user = user, me = me, offline = false) }
            startSync(workspace.id)
            scope.launch { push?.registerAgain(api) }
        } catch (e: ApiError.SignedOut) {
            signedOut()
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiError) {
            // Offline or a server error at launch with a session: keep the session, show the last workspace (its
            // inbox fills when the server answers) and try again (security review of the iPhone app, point 1).
            val (user, me) = remembered() ?: (null to null)
            if (me?.workspace != null) {
                api.workspaceId = me.workspace.id
                _state.update { it.copy(phase = Phase.Ready, user = user, me = me, offline = true) }
            } else if (_state.value.phase == Phase.Starting) {
                _state.update { it.copy(phase = Phase.Ready, offline = true) }
            }
            scope.launch {
                delay(RETRY_MS)
                if (_state.value.offline && jobs.isEmpty()) start()
            }
        }
    }

    /**
     * Signs out on this phone at once, also without a connection. The session (and the push token) is kept as a
     * pending sign-out until the server confirmed `push.unsubscribe` and `/api/auth/sign-out` ([finishSignOuts]).
     */
    suspend fun signOut() {
        val token = push?.release(always = true)
        api.session()?.let { pendingSignOuts = pendingSignOuts + PendingSignOut(it, token) }
        signedOut()
        finishSignOuts()
    }

    private fun signedOut() {
        live.leave()
        stopSync()
        // The server ended the session (401): no more pushes for it here either.
        push?.release(always = false)
        api.forgetSession()
        vault[LAST] = null
        synced = emptyList()
        syncedContacts = emptyList()
        sent.clear()
        // Writes of the old session never go out with another (security review L1).
        entries = emptyList()
        outbox.save(entries)
        onSessionEnd()
        _state.value = AppState(phase = Phase.SignedOut)
        if (pendingSignOuts.isNotEmpty()) scope.launch { retrySignOuts() }
    }

    /** Another server was chosen: nothing of the old one stays (outbox, web view data). */
    fun serverChanged() {
        entries = emptyList()
        outbox.save(entries)
        onSessionEnd()
    }

    // Sign-outs the server has not heard yet

    private var pendingSignOuts: List<PendingSignOut>
        get() = runCatching {
            json.parseToJsonElement(vault[PENDING] ?: "[]").arr()?.mapNotNull { e ->
                PendingSignOut(
                    PendingSession(e["origin"].str() ?: return@mapNotNull null, e["cookie"].str() ?: return@mapNotNull null, e["workspaceId"].str()),
                    e["pushToken"].str(),
                )
            }
        }.getOrNull() ?: emptyList()
        set(value) {
            vault[PENDING] = if (value.isEmpty()) null else JsonArray(
                value.map {
                    jsonOf("origin" to it.session.origin, "cookie" to it.session.cookie, "workspaceId" to it.session.workspaceId, "pushToken" to it.pushToken)
                },
            ).toString()
        }

    private val signingOut = Mutex()

    /**
     * Sends every pending sign-out: the push endpoint first (it needs the session), then the session itself. One that
     * the server answers (also 401: the session is gone already) is done; without a connection or on a 5xx it stays.
     */
    suspend fun finishSignOuts() = signingOut.withLock {
        for (p in pendingSignOuts) {
            try {
                p.pushToken?.let {
                    val status = api.sendWithSession(p.session, "/v1/actions/push.unsubscribe", jsonOf("endpoint" to "fcm:$it", "everywhere" to true))
                    if (status >= 500) continue
                }
                if (api.sendWithSession(p.session, "/api/auth/sign-out", jsonOf()) >= 500) continue
                pendingSignOuts = pendingSignOuts.filter { it != p }
            } catch (e: ApiError.Offline) {
                break
            }
        }
    }

    private var retrying = false

    private suspend fun retrySignOuts() {
        if (retrying) return
        retrying = true
        try {
            while (pendingSignOuts.isNotEmpty()) {
                finishSignOuts()
                if (pendingSignOuts.isEmpty()) break
                delay(RETRY_MS)
            }
        } finally {
            retrying = false
        }
    }

    /**
     * Runs in the store's scope: the screen that asks leaves the composition once the phase is Starting, and its scope
     * would cancel the start half-way (the app then stays on the spinner).
     */
    fun switchWorkspace(id: String) {
        if (id == _state.value.me?.workspace?.id) return
        scope.launch {
            try {
                auth.setActiveWorkspace(id)
            } catch (e: ApiError) {
                note(e)
                return@launch
            }
            stopSync()
            // Without the old workspace's header: the server refuses it now (workspace_switched), and start() would
            // keep showing the old workspace as offline.
            api.workspaceId = null
            synced = emptyList()
            sent.clear()
            _state.update { AppState(phase = Phase.Starting, user = it.user) }
            start()
        }
    }

    /** The person and workspace of the last start, encrypted in the vault, for a start without a connection. */
    private fun remember(user: SessionUser, me: Me) {
        val ws = me.workspace ?: return
        vault[LAST] = jsonOf(
            "user" to mapOf("id" to user.id, "name" to user.name, "email" to user.email),
            "actorId" to me.actorId,
            "permissions" to me.permissions,
            "workspace" to mapOf("id" to ws.id, "name" to ws.name),
            "workspaces" to me.workspaces.map { mapOf("id" to it.id, "name" to it.name, "disabled" to it.disabled) },
        ).toString()
    }

    private fun remembered(): Pair<SessionUser, Me>? = runCatching {
        val e = json.parseToJsonElement(vault[LAST] ?: return null)
        val u = e["user"]
        SessionUser(u["id"].str() ?: return null, u["name"].str() ?: "", u["email"].str() ?: "") to Me.from(e)
    }.getOrNull()

    fun clearNotice() = _state.update { it.copy(notice = null) }

    fun note(error: ApiError) = _state.update { it.copy(notice = error) }

    fun openCall(id: String?) = _state.update { it.copy(openCallId = id) }

    // Read sync

    private fun startSync(workspace: String) {
        stopSync()
        if (!follow) return
        streams.forEach { stream -> jobs += scope.launch { follow(stream, workspace) } }
        jobs += scope.launch {
            // The outbox goes out as soon as the server answers again; confirmed writes stop covering the rows.
            while (true) {
                flush()
                if (sent.isNotEmpty()) applyPending()
                delay(FLUSH_MS)
            }
        }
    }

    private fun stopSync() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        streams.forEach { it.reset() }
    }

    /** Reads a table, then waits for its changes (Electric's long poll) for as long as the app runs. */
    private suspend fun follow(stream: ShapeStream, workspace: String) {
        var live = false
        var wait = 1_000L
        while (true) {
            try {
                val changed = stream.sync(api, workspace, live)
                if (changed || !live) rebuild(stream)
                if (_state.value.offline) _state.update { it.copy(offline = false) }
                live = true
                wait = 1_000L
            } catch (e: ApiError.SignedOut) {
                signedOut()
                return
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e is ApiError.Offline) _state.update { it.copy(offline = true) }
                delay(wait)
                wait = minOf(wait * 2, 30_000L)
            }
        }
    }

    /** Pull to refresh (and the tests): every table now, without waiting for the long poll; then the outbox. */
    suspend fun refresh() {
        val workspace = api.workspaceId ?: return start()
        if (_state.value.offline && jobs.isEmpty()) return start()
        for (stream in streams) {
            try {
                if (stream.sync(api, workspace, live = false) || !_state.value.loaded) rebuild(stream)
            } catch (e: ApiError.SignedOut) {
                return signedOut()
            } catch (e: ApiError) {
                _state.update { it.copy(offline = e is ApiError.Offline) }
                return
            }
        }
        flush()
    }

    private fun rebuild(stream: ShapeStream) {
        val rows = stream.rows.values
        when (stream.table) {
            "calls" -> {
                synced = rows.mapNotNull(Call::from)
                applyPending(loaded = true)
            }
            "contacts" -> {
                syncedContacts = rows.mapNotNull(Contact::from)
                applyPending()
            }
            "transcript_segments" -> _state.update { s ->
                s.copy(segments = rows.mapNotNull(Segment::from).groupBy { it.callId }.mapValues { (_, v) -> v.sortedBy { it.atMs } })
            }
            "bookings" -> _state.update { s -> s.copy(bookings = rows.mapNotNull(Booking::from)) }
            "assistants" -> {
                val list = rows.mapNotNull { r ->
                    val id = r.string("id") ?: return@mapNotNull null
                    val name = r.string("name") ?: return@mapNotNull null
                    if (r.instant("deleted_at") != null) null else Triple(id, name, r.instant("created_at") ?: Instant.EPOCH)
                }
                _state.update { s ->
                    s.copy(assistants = list.associate { it.first to it.second }, mainAssistant = list.minByOrNull { it.third }?.first)
                }
            }
        }
    }

    // Changes made here

    /** Puts this phone's own changes (the outbox, then the confirmed ones) over the synced calls. */
    private fun applyPending(loaded: Boolean? = null) {
        val now = Instant.now()
        sent.entries.removeAll { it.value.second.isBefore(now) }
        val workspace = api.workspaceId
        val changes = (sent.values.sortedBy { it.second }.map { it.first } + entries).filter { it.workspaceId == workspace }
        val calls = synced.map { call -> changes.fold(call) { c, e -> if (e.callId == c.id) Patches.apply(e, c) else c } }
        val contacts = syncedContacts.map { contact ->
            changes.fold(contact) { c, e -> if (e.contactId == c.id) Patches.applyContact(e, c) else c }
        }
        _state.update {
            it.copy(
                calls = calls,
                contacts = contacts.associateBy { c -> c.id },
                loaded = loaded ?: it.loaded,
                waiting = entries.count { e -> e.workspaceId == workspace },
            )
        }
    }

    /** One write on a call (`call:write`). */
    fun run(action: String, call: Call, input: Map<String, Any?> = emptyMap()) {
        if (!_state.value.canWrite) return
        enqueue(action, input + ("callId" to call.id))
    }

    /** One write of the action registry: shown at once, kept in the outbox, sent now or when the server answers again. */
    private fun enqueue(action: String, input: Map<String, Any?>) {
        val workspace = api.workspaceId ?: return
        val body = jsonOf(*input.toList().toTypedArray())
        entries = entries + OutboxEntry(UUID.randomUUID().toString(), workspace, action, body)
        outbox.save(entries)
        applyPending()
        scope.launch { flush() }
    }

    /** Sends the outbox in order. A refused write is taken back with a notice; without a connection it waits. */
    suspend fun flush() = flushing.withLock {
        while (true) {
            val entry = entries.firstOrNull { it.workspaceId == api.workspaceId } ?: break
            try {
                api.action(entry.action, entry.input, key = entry.key)
                sent[entry.key] = entry to Instant.now().plusMillis(KEEP_SENT_MS)
                drop(entry)
            } catch (e: ApiError.SignedOut) {
                signedOut()
                break
            } catch (e: ApiError.Offline) {
                _state.update { it.copy(offline = true) }
                break
            } catch (e: ApiError.Refused) {
                // A server error waits for the next try; a refusal (4xx) is final.
                if (e.status >= 500) break
                drop(entry)
                note(e)
            }
        }
    }

    private fun drop(entry: OutboxEntry) {
        entries = entries.filter { it.key != entry.key }
        outbox.save(entries)
        applyPending()
    }

    // The actions (packages/actions/src/calls.ts)

    fun markDone(call: Call) = run("call.markDone", call)
    fun markNotDone(call: Call) = run("call.markNotDone", call)
    fun markRead(call: Call) {
        if (call.unread) run("call.markRead", call)
    }
    fun markUnread(call: Call) = run("call.markUnread", call)
    fun remind(call: Call, at: Instant) = run("call.remind", call, mapOf("at" to Timestamp.iso(at)))
    fun clearReminder(call: Call) = run("call.clearReminder", call)
    fun markSpam(call: Call) = run("call.markSpam", call)
    fun markNotSpam(call: Call) = run("call.markNotSpam", call)

    /**
     * Editing a contact: `contact.update` (packages/actions/src/settings.ts), the action the web app's contact page
     * uses. Only the fields that changed are sent; an emptied field becomes null, as on the web.
     */
    fun updateContact(contact: Contact, name: String, company: String, email: String, address: String, note: String) {
        if (!_state.value.canEditContacts) return
        val before = mapOf("name" to contact.name, "company" to contact.company, "email" to contact.email, "address" to contact.address, "note" to contact.note)
        val after = mapOf("name" to name, "company" to company, "email" to email, "address" to address, "note" to note)
        val changed = after.mapValues { it.value.trim() }.filter { (k, v) -> v != (before[k] ?: "") }.mapValues { (_, v) -> v.ifEmpty { null } }
        if (changed.isEmpty()) return
        enqueue("contact.update", changed + ("contactId" to contact.id))
    }

    companion object {
        private const val LAST = "lastStart"
        private const val PENDING = "pendingSignOuts"
        private const val RETRY_MS = 10_000L
        private const val FLUSH_MS = 15_000L
        /** Long enough for read sync to bring a confirmed write back. */
        private const val KEEP_SENT_MS = 20_000L
    }
}

/** What each action changes on a call: the same as its `patch` in packages/actions/src/calls.ts. */
object Patches {
    fun apply(entry: OutboxEntry, c: Call): Call = when (entry.action) {
        "call.markDone" -> c.copy(inboxState = "done", unread = false)
        "call.markNotDone" -> c.copy(inboxState = "open")
        "call.markRead" -> c.copy(unread = false)
        "call.markUnread" -> c.copy(unread = true)
        "call.remind" -> c.copy(reminderAt = entry.input["at"].str()?.let(Timestamp::parse), reminderLabel = null)
        "call.clearReminder" -> c.copy(reminderAt = null, reminderLabel = null)
        "call.markSpam" -> c.copy(outcome = "spam", unread = false)
        "call.markNotSpam" -> c.copy(outcome = "callback", inboxState = "open")
        else -> c
    }

    /** `contact.update`: the fields the input names (null empties one). */
    fun applyContact(entry: OutboxEntry, c: Contact): Contact {
        if (entry.action != "contact.update") return c
        val i = entry.input
        fun field(key: String, old: String?) = if (i.containsKey(key)) i[key].str() else old
        return c.copy(
            name = field("name", c.name),
            company = field("company", c.company),
            email = field("email", c.email),
            address = field("address", c.address),
            note = field("note", c.note),
        )
    }
}
