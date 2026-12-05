package ai.linedesk.app.model

import ai.linedesk.app.api.Row
import ai.linedesk.app.api.arr
import ai.linedesk.app.api.bool
import ai.linedesk.app.api.get
import ai.linedesk.app.api.instant
import ai.linedesk.app.api.int
import ai.linedesk.app.api.json
import ai.linedesk.app.api.str
import ai.linedesk.app.api.string
import java.time.Instant

// The synced rows the app shows, with the columns of packages/db/src/schema.ts (snake_case there and in the rows,
// camelCase here). Each is read from a read-sync row; a row without its required columns is skipped.

data class ActionItem(val text: String, val done: Boolean)

data class CallField(val label: String, val value: String)

data class Call(
    val id: String,
    val contactId: String? = null,
    val fromNumber: String,
    val toNumber: String = "",
    /** `in` or `out`. */
    val direction: String = "in",
    /** `phone`, `test`, `sample` or `simulated`. */
    val source: String = "phone",
    val startedAt: Instant,
    val endedAt: Instant? = null,
    val durationSec: Int? = null,
    /** `live` or `completed`. */
    val status: String = "completed",
    /** booked, rescheduled, cancelled, callback, message, answered, transferred, hangup, spam; null while live. */
    val outcome: String? = null,
    /** `urgent`, `normal` or `low`. */
    val urgency: String = "normal",
    val title: String? = null,
    val summary: String? = null,
    val actionItems: List<ActionItem> = emptyList(),
    val fields: List<CallField> = emptyList(),
    /** `ai` or `human`. */
    val answeredBy: String = "ai",
    val recordingKey: String? = null,
    /** `open` or `done`. */
    val inboxState: String = "open",
    val reminderAt: Instant? = null,
    val reminderLabel: String? = null,
    val unread: Boolean = false,
    val spamLikely: Boolean = false,
    val assistantId: String? = null,
    val deletedAt: Instant? = null,
) {
    val isLive get() = status == "live"
    val isUrgent get() = urgency == "urgent"
    val isDone get() = inboxState == "done"
    val hasRecording get() = recordingKey != null && !isLive

    /** The first open action item: what to do next. */
    val nextStep: String? get() = actionItems.firstOrNull { !it.done }?.text

    companion object {
        fun from(row: Row): Call? {
            val id = row.string("id") ?: return null
            val from = row.string("from_number") ?: return null
            val started = row.instant("started_at") ?: return null
            return Call(
                id = id,
                contactId = row.string("contact_id"),
                fromNumber = from,
                toNumber = row.string("to_number") ?: "",
                direction = row.string("direction") ?: "in",
                source = row.string("source") ?: "phone",
                startedAt = started,
                endedAt = row.instant("ended_at"),
                durationSec = row.int("duration_sec"),
                status = row.string("status") ?: "completed",
                outcome = row.string("outcome"),
                urgency = row.string("urgency") ?: "normal",
                title = row.string("title"),
                summary = row.string("summary"),
                actionItems = row.json("action_items").arr().orEmpty().mapNotNull { item ->
                    item["text"].str()?.let { ActionItem(it, item["done"].bool() ?: false) }
                },
                fields = row.json("fields").arr().orEmpty().mapNotNull { f ->
                    val label = f["label"].str() ?: return@mapNotNull null
                    f["value"].str()?.let { CallField(label, it) }
                },
                answeredBy = row.string("answered_by") ?: "ai",
                recordingKey = row.string("recording_key"),
                inboxState = row.string("inbox_state") ?: "open",
                reminderAt = row.instant("reminder_at"),
                reminderLabel = row.string("reminder_label"),
                unread = row.bool("unread") ?: false,
                spamLikely = row.bool("spam_likely") ?: false,
                assistantId = row.string("assistant_id"),
                deletedAt = row.instant("deleted_at"),
            )
        }
    }
}

data class Contact(
    val id: String,
    val name: String? = null,
    val company: String? = null,
    val phone: String,
    val email: String? = null,
    val address: String? = null,
    val note: String? = null,
    val blockedAt: Instant? = null,
    val deletedAt: Instant? = null,
    val mergedInto: String? = null,
) {
    /** The name, else the number. */
    val displayName: String get() = name?.takeIf { it.isNotBlank() } ?: Format.phone(phone)

    companion object {
        fun from(row: Row): Contact? = Contact(
            id = row.string("id") ?: return null,
            name = row.string("name"),
            company = row.string("company"),
            phone = row.string("phone") ?: return null,
            email = row.string("email"),
            address = row.string("address"),
            note = row.string("note"),
            blockedAt = row.instant("blocked_at"),
            deletedAt = row.instant("deleted_at"),
            mergedInto = row.string("merged_into"),
        )
    }
}

/** One line of a transcript. [speaker]: `agent` (the assistant), `caller`, `human` (a member who took over) or `system`. */
data class Segment(val id: String, val callId: String, val speaker: String, val text: String, val atMs: Int) {
    companion object {
        fun from(row: Row): Segment? = Segment(
            id = row.string("id") ?: return null,
            callId = row.string("call_id") ?: return null,
            speaker = row.string("speaker") ?: return null,
            text = row.string("text") ?: return null,
            atMs = row.int("at_ms") ?: 0,
        )
    }
}

/** [status]: `confirmed`, `rescheduled` or `cancelled`. */
data class Booking(val id: String, val callId: String?, val contactId: String?, val startAt: Instant, val status: String) {
    companion object {
        fun from(row: Row): Booking? = Booking(
            id = row.string("id") ?: return null,
            callId = row.string("call_id"),
            contactId = row.string("contact_id"),
            startAt = row.instant("start_at") ?: return null,
            status = row.string("status") ?: "confirmed",
        )
    }
}

/** A workspace the member belongs to (in `GET /v1/me`). */
data class Workspace(val id: String, val name: String, val disabled: Boolean = false)

/** What the app needs from `GET /v1/me`. */
data class Me(val actorId: String, val permissions: List<String>, val workspace: Workspace?, val workspaces: List<Workspace>) {
    companion object {
        fun from(body: kotlinx.serialization.json.JsonElement?): Me {
            fun ws(e: kotlinx.serialization.json.JsonElement?) =
                e["id"].str()?.let { Workspace(it, e["name"].str() ?: "", e["disabled"].bool() ?: false) }
            return Me(
                actorId = body["actorId"].str() ?: "",
                permissions = body["permissions"].arr().orEmpty().mapNotNull { it.str() },
                workspace = ws(body["workspace"]),
                workspaces = body["workspaces"].arr().orEmpty().mapNotNull(::ws),
            )
        }
    }
}
