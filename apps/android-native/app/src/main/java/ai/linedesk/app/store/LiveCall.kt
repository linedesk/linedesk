package ai.linedesk.app.store

import ai.linedesk.app.api.ApiClient
import ai.linedesk.app.api.ApiError
import ai.linedesk.app.api.jsonOf
import ai.linedesk.app.api.get
import ai.linedesk.app.api.str
import ai.linedesk.app.model.Call
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

enum class LivePhase { Idle, Joining, Listening, HandingOff, Talking }

/** Why joining or taking over did not work; the screen says it in the reader's words (ui/LiveControls.kt). */
sealed interface LiveProblem {
    /** The server's own words, for the refusals that are already plain (another member took it, ...). */
    data class Words(val text: String) : LiveProblem
    data object NotSetUp : LiveProblem
    data object Ended : LiveProblem
    data object JoinFailed : LiveProblem
    data object JoinFailedShort : LiveProblem
    data object Unreachable : LiveProblem
    data object Refused : LiveProblem
    data object HandOffTimeout : LiveProblem
    data object MicBlocked : LiveProblem
}

data class LiveState(
    val callId: String? = null,
    val phase: LivePhase = LivePhase.Idle,
    val muted: Boolean = false,
    val problem: LiveProblem? = null,
) {
    fun isOn(id: String) = callId == id && phase != LivePhase.Idle
}

/** A LiveKit room as the app uses it; the SDK lives only in [LiveKitRooms] (core rule 4), tests use a fake. */
interface LiveRoom {
    suspend fun connect(url: String, token: String)
    suspend fun setMicrophone(on: Boolean)
    val ownSid: String?
    /** The attributes of everyone else in the room (the assistant's `linedesk.handOff`). */
    val remoteAttributes: List<Map<String, String>>
    val connected: Boolean
    fun disconnect()
}

fun interface LiveRooms {
    fun create(): LiveRoom
}

/**
 * Listening in to a live call and taking it over (`call.listen`, `call.takeOver`), as the web app
 * (apps/web/src/call/liveSession.ts) and the iPhone app (Store/LiveCall.swift) do: the API signs a short-lived LiveKit
 * token for the call's room. Listening can only hear. Taking over asks for the microphone first, joins with it off and
 * turns it on once the assistant has told the caller and left the conversation (it says so in the `linedesk.handOff`
 * attribute on itself: `<our sid>:ready` or `:refused`). One session for the whole app, so another screen keeps the
 * audio; [onActive] keeps a foreground service running while it is on (audio with the screen off).
 */
class LiveCall(
    private val api: ApiClient,
    private val scope: CoroutineScope,
    private val rooms: LiveRooms?,
    private val onActive: (LiveState) -> Unit = {},
) {
    private val _state = MutableStateFlow(LiveState())
    val state: StateFlow<LiveState> = _state.asStateFlow()

    /** False without the SDK (tests that do not need it): the controls stay hidden. */
    val available: Boolean get() = rooms != null

    private var room: LiveRoom? = null
    /** Bumped by every start and stop, so a late answer of an abandoned attempt is ignored. */
    private var attempt = 0
    private var watcher: Job? = null

    private class Failure(val problem: LiveProblem) : Exception()

    suspend fun listen(call: Call) {
        val mine = ++attempt
        drop()
        start(call)
        try {
            val next = join("call.listen", call)
            if (mine != attempt) return next.disconnect()
            room = next
            set { it.copy(phase = LivePhase.Listening) }
            watch(next)
        } catch (e: TimeoutCancellationException) {
            fail(e, mine)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            fail(e, mine)
        }
    }

    /** The microphone first (a refusal costs nothing), then the token, then the hand-over. */
    suspend fun takeOver(call: Call, microphone: suspend () -> Boolean) {
        val mine = ++attempt
        start(call)
        try {
            if (!microphone()) throw Failure(LiveProblem.MicBlocked)
            // Keeps hearing the call until the take-over joins.
            val next = join("call.takeOver", call, before = { drop() })
            if (mine != attempt) return next.disconnect()
            room = next
            set { it.copy(phase = LivePhase.HandingOff) }
            watch(next)
            when (handOff(next)) {
                "ready" -> {
                    if (mine != attempt) return
                    next.setMicrophone(true)
                    set { it.copy(phase = LivePhase.Talking) }
                }
                else -> throw Failure(LiveProblem.Refused)
            }
        } catch (e: TimeoutCancellationException) {
            fail(e, mine)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            fail(e, mine)
        }
    }

    /** Stops listening, or hangs up after taking over (which ends the call for the caller too). */
    fun leave() {
        attempt++
        drop()
        set { LiveState() }
    }

    fun toggleMute() {
        val current = room ?: return
        if (_state.value.phase != LivePhase.Talking) return
        val muted = !_state.value.muted
        set { it.copy(muted = muted) }
        scope.launch { runCatching { current.setMicrophone(!muted) } }
    }

    fun clearProblem() = set { it.copy(problem = null) }

    // ...

    private fun set(change: (LiveState) -> LiveState) {
        val before = _state.value
        _state.update(change)
        val after = _state.value
        if ((before.phase == LivePhase.Idle) != (after.phase == LivePhase.Idle) || before.phase != after.phase) onActive(after)
    }

    private fun start(call: Call) = set { LiveState(callId = call.id, phase = LivePhase.Joining) }

    private suspend fun join(action: String, call: Call, before: (() -> Unit)? = null): LiveRoom {
        val answer = try {
            withTimeout(JOIN_TIMEOUT_MS) { api.action(action, jsonOf("callId" to call.id)) }
        } catch (e: ApiError.Refused) {
            throw Failure(joinProblem(e.words ?: ""))
        }
        val url = answer["url"].str()
        val token = answer["token"].str()
        if (url == null || token == null) throw Failure(LiveProblem.JoinFailed)
        before?.invoke()
        val next = rooms?.create() ?: throw Failure(LiveProblem.JoinFailed)
        try {
            withTimeout(JOIN_TIMEOUT_MS) { next.connect(url, token) }
        } catch (e: Throwable) {
            next.disconnect()
            throw e
        }
        return next
    }

    /** Waits until the assistant has handed the call over (`ready`) or could not (`refused`). */
    private suspend fun handOff(room: LiveRoom): String {
        val deadline = System.currentTimeMillis() + HAND_OFF_TIMEOUT_MS
        while (System.currentTimeMillis() < deadline) {
            val own = room.ownSid.orEmpty()
            for (attributes in room.remoteAttributes) {
                val parts = attributes[HAND_OFF_ATTRIBUTE].orEmpty().split(":")
                if (parts.size == 2 && parts[0] == own && (parts[1] == "ready" || parts[1] == "refused")) return parts[1]
            }
            if (!room.connected) throw Failure(LiveProblem.Refused)
            delay(POLL_MS)
        }
        throw Failure(LiveProblem.HandOffTimeout)
    }

    /** The call ended (the room closed) or the connection is gone for good: back to idle. */
    private fun watch(watched: LiveRoom) {
        watcher?.cancel()
        watcher = scope.launch {
            while (true) {
                delay(WATCH_MS)
                if (room !== watched) return@launch
                if (!watched.connected) {
                    room = null
                    watched.disconnect()
                    set {
                        LiveState(problem = if (it.phase == LivePhase.HandingOff) LiveProblem.Refused else null)
                    }
                    return@launch
                }
            }
        }
    }

    private fun drop() {
        watcher?.cancel()
        watcher = null
        val current = room
        room = null
        current?.disconnect()
    }

    private fun fail(error: Throwable, mine: Int) {
        if (mine != attempt) return
        drop()
        val problem = when (error) {
            is Failure -> error.problem
            is TimeoutCancellationException, is ApiError.Offline -> LiveProblem.Unreachable
            else -> LiveProblem.JoinFailedShort
        }
        set { LiveState(problem = problem) }
    }

    companion object {
        /** packages/actions/src/live-call.ts HAND_OFF_ATTRIBUTE. */
        const val HAND_OFF_ATTRIBUTE = "linedesk.handOff"
        const val JOIN_TIMEOUT_MS = 15_000L
        const val HAND_OFF_TIMEOUT_MS = 20_000L
        private const val POLL_MS = 250L
        private const val WATCH_MS = 1_000L

        /** The server's refusal in plain words; LiveKit and other internals stay out (joinErrorText on the web). */
        fun joinProblem(error: String): LiveProblem {
            val lower = error.lowercase()
            if ("not set up" in lower || "not configured" in lower) return LiveProblem.NotSetUp
            if ("ended" in lower || "not found" in lower) return LiveProblem.Ended
            if (listOf("already took", "putting this call through", "signed-in member", "member of the workspace").any { it in lower }) {
                return LiveProblem.Words(error)
            }
            return LiveProblem.JoinFailed
        }
    }
}
