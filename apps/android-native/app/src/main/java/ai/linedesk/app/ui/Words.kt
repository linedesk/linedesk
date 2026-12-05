package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.api.ApiError
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.Contact
import ai.linedesk.app.model.Format
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.InboxView
import ai.linedesk.app.model.ReminderPreset
import ai.linedesk.app.store.AppState
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import java.time.Instant

// The words the screens build from data: always from strings.xml (core rule 10).

@Composable
fun assistantName(state: AppState, call: Call? = null): String = state.assistantName(call) ?: stringResource(R.string.assistant_default_name)

@Composable
fun viewTitle(view: InboxView, assistant: String): String = when (view) {
    InboxView.All -> stringResource(R.string.inbox_view_all)
    InboxView.You -> stringResource(R.string.inbox_view_you)
    InboxView.Ai -> stringResource(R.string.inbox_view_ai, assistant)
    InboxView.Spam -> stringResource(R.string.inbox_view_spam)
    InboxView.Reminders -> stringResource(R.string.inbox_view_reminders)
    InboxView.Done -> stringResource(R.string.inbox_view_done)
}

@Composable
fun viewEmpty(view: InboxView, assistant: String): String = when (view) {
    InboxView.All -> stringResource(R.string.inbox_empty_all)
    InboxView.You -> stringResource(R.string.inbox_empty_you)
    InboxView.Ai -> stringResource(R.string.inbox_empty_ai, assistant)
    InboxView.Spam -> stringResource(R.string.inbox_empty_spam)
    InboxView.Reminders -> stringResource(R.string.inbox_empty_reminders)
    InboxView.Done -> stringResource(R.string.inbox_empty_done)
}

/** Who called: a test call says so; then the contact's name; else the number. */
@Composable
fun callerName(call: Call, contact: Contact?): String = when {
    call.source == "test" -> stringResource(R.string.inbox_caller_test_call)
    else -> Inbox.contactName(contact) ?: Format.phone(call.fromNumber)
}

@Composable
fun callTitle(call: Call): String =
    call.title ?: stringResource(if (call.isLive) R.string.inbox_status_in_progress else R.string.inbox_status_call)

/** In a list: the time today, "Yesterday", the weekday this week, else the date. */
@Composable
fun listTime(at: Instant): String = when (val days = Format.daysAgo(at)) {
    0L -> Format.time(at)
    1L -> stringResource(R.string.time_yesterday)
    null -> Format.date(at)
    else -> if (days > 0) Format.weekday(at) else Format.date(at)
}

/** On the call page: "Today, 9:38 AM", "Yesterday, 2:40 PM", else the date and time. */
@Composable
fun callTime(at: Instant): String = when (Format.daysAgo(at)) {
    0L -> stringResource(R.string.time_today_at, Format.time(at))
    1L -> stringResource(R.string.time_yesterday_at, Format.time(at))
    else -> Format.dateTime(at)
}

@Composable
fun reminderLabel(preset: ReminderPreset): String = stringResource(
    when (preset) {
        ReminderPreset.LaterToday -> R.string.inbox_remind_option_later_today
        ReminderPreset.TomorrowMorning -> R.string.inbox_remind_option_tomorrow_morning
        ReminderPreset.InTwoDays -> R.string.inbox_remind_option_in_two_days
        ReminderPreset.NextWeek -> R.string.inbox_remind_option_next_week
        ReminderPreset.InAMonth -> R.string.inbox_remind_option_in_a_month
    },
)

/** A failed step in the reader's words: Better Auth's known codes in ours, an action's own error as the server said it. */
@Composable
fun errorWords(error: ApiError): String = when (error) {
    ApiError.SignedOut -> stringResource(R.string.error_signed_out)
    ApiError.Offline -> stringResource(R.string.error_offline)
    is ApiError.Refused -> when (error.code) {
        "INVALID_EMAIL_OR_PASSWORD" -> stringResource(R.string.auth_error_invalid_email_or_password)
        "INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS" -> stringResource(R.string.auth_error_bad_code)
        "INVALID_EMAIL" -> stringResource(R.string.auth_error_invalid_email)
        "APP_SIGN_IN_REFUSED" -> stringResource(R.string.auth_app_sign_in_failed)
        "ACCOUNT_DISABLED" -> stringResource(R.string.auth_error_disabled)
        else -> error.words ?: stringResource(R.string.error_generic)
    }
}
