package ai.linedesk.app.model

import java.time.DayOfWeek
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

/** The inbox's views, derived from each call, never stored (docs/architecture.md §9; apps/web/src/inbox-model.ts). */
enum class InboxView {
    /** Every open call: Needs you and Handled together (the default). */
    All,

    /** Needs you: urgent, live, or the assistant left something for a person (callback, message, hang-up). */
    You,

    /** Handled by the assistant. */
    Ai,
    Spam,
    Reminders,
    Done,
}

/** How a call went: the row's tag and the call page's header. */
enum class CallStatus { Live, Missed, HungUp, Spam, Outbound, Answered }

object Inbox {
    private val needsPerson = setOf("callback", "message", "hangup")

    fun view(call: Call, now: Instant = Instant.now()): InboxView = when {
        call.inboxState == "done" -> InboxView.Done
        hasReminder(call, now) -> InboxView.Reminders
        call.outcome == "spam" -> InboxView.Spam
        // A test call from the app never needs a person (us-44, apps/web/src/inbox-model.ts tabOf).
        call.source == "test" -> InboxView.Ai
        call.isLive || call.isUrgent || call.outcome in needsPerson -> InboxView.You
        else -> InboxView.Ai
    }

    fun hasReminder(call: Call, now: Instant = Instant.now()) = call.reminderAt?.isAfter(now) == true

    /** All lists the calls of Needs you and Handled; every other view only its own. */
    fun contains(view: InboxView, own: InboxView) =
        if (view == InboxView.All) own == InboxView.You || own == InboxView.Ai else own == view

    /** The calls of a view: a live call on top, then newest first; Reminders by when they come back. */
    fun list(calls: List<Call>, view: InboxView, now: Instant = Instant.now()): List<Call> {
        val shown = calls.filter { it.deletedAt == null && contains(view, view(it, now)) }
        if (view == InboxView.Reminders) return shown.sortedBy { it.reminderAt ?: now }
        return shown.sortedWith(compareByDescending<Call> { it.isLive }.thenByDescending { it.startedAt })
    }

    /** How many calls each view holds (the segmented buttons). */
    fun counts(calls: List<Call>, now: Instant = Instant.now()): Map<InboxView, Int> =
        calls.filter { it.deletedAt == null }.groupingBy { view(it, now) }.eachCount().let { own ->
            own + (InboxView.All to (own[InboxView.You] ?: 0) + (own[InboxView.Ai] ?: 0))
        }

    /** The inbox's badge: unread calls in Needs you. */
    fun unreadNeedsYou(calls: List<Call>, now: Instant = Instant.now()) = list(calls, InboxView.You, now).count { it.unread }

    /** Calls in progress now (the live-call bar), newest first. Test calls from the app too: they are live calls. */
    fun live(calls: List<Call>) = calls.filter { it.isLive && it.deletedAt == null && it.source != "sample" }.sortedByDescending { it.startedAt }

    /** Calls the assistant answered today (the inbox's subtitle). */
    fun answeredToday(calls: List<Call>, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): Int {
        val today = now.atZone(zone).toLocalDate()
        return calls.count {
            it.deletedAt == null && it.direction == "in" && it.answeredBy == "ai" && it.outcome != "hangup" &&
                it.source == "phone" && it.startedAt.atZone(zone).toLocalDate() == today
        }
    }

    /**
     * `Missed`: nobody picked up; `HungUp`: answered, and the caller left without a word. Needs the transcript; without
     * it a hang-up counts as missed.
     */
    fun status(call: Call, segments: List<Segment> = emptyList()): CallStatus = when {
        call.isLive -> CallStatus.Live
        call.direction == "out" -> CallStatus.Outbound
        call.outcome == "spam" -> CallStatus.Spam
        call.outcome != "hangup" -> CallStatus.Answered
        segments.any { it.speaker == "agent" || it.speaker == "human" } -> CallStatus.HungUp
        else -> CallStatus.Missed
    }

    /**
     * The number Call back dials: the caller's, when known; never for spam or a blocked number
     * (apps/web/src/inbox-model.ts callBackNumber).
     */
    fun callBackNumber(call: Call, contact: Contact?): String? {
        if (!call.fromNumber.startsWith("+") || call.outcome == "spam" || call.spamLikely || contact?.blockedAt != null) return null
        return call.fromNumber
    }

    /** The contact's name when known (null: the screen says "Test call" or the number). */
    fun contactName(contact: Contact?): String? = contact?.takeIf { it.deletedAt == null }?.name?.takeIf { it.isNotBlank() }

    /** Calls from the same number in the 24 hours before this one (the "3 calls" on a card). */
    fun repeats(call: Call, calls: List<Call>): Int {
        val since = call.startedAt.minus(Duration.ofHours(24))
        return calls.count { it.fromNumber == call.fromNumber && it.deletedAt == null && !it.startedAt.isAfter(call.startedAt) && !it.startedAt.isBefore(since) }
    }
}

/** A time "Remind me" offers (apps/web/src/inbox/remind.ts). */
enum class ReminderPreset { LaterToday, TomorrowMorning, InTwoDays, NextWeek, InAMonth }

data class ReminderOption(val preset: ReminderPreset, val at: Instant)

/** The reminder times: mornings at 8:00, "Later today" only while it still lands before 19:00. */
object Reminders {
    fun options(now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): List<ReminderOption> {
        val local = now.atZone(zone)
        fun morning(date: java.time.LocalDate) = date.atTime(8, 0).atZone(zone).toInstant()
        val out = mutableListOf<ReminderOption>()
        val later = local.plusHours(3)
        if (later.toLocalDate() == local.toLocalDate() && later.hour < 19) out += ReminderOption(ReminderPreset.LaterToday, later.toInstant())
        out += ReminderOption(ReminderPreset.TomorrowMorning, morning(local.toLocalDate().plusDays(1)))
        out += ReminderOption(ReminderPreset.InTwoDays, morning(local.toLocalDate().plusDays(2)))
        // Next Monday (a week ahead on a Monday).
        out += ReminderOption(ReminderPreset.NextWeek, morning(local.toLocalDate().with(TemporalAdjusters.next(DayOfWeek.MONDAY))))
        out += ReminderOption(ReminderPreset.InAMonth, morning(local.toLocalDate().plusMonths(1)))
        return out
    }
}
