package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.CallStatus
import ai.linedesk.app.model.Contact
import ai.linedesk.app.model.Format
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.Segment
import ai.linedesk.app.store.AppState
import ai.linedesk.app.store.Store
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Done
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.automirrored.outlined.PhoneCallback
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.BottomAppBar
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/**
 * One call (version B's cards, with version C's "1 of 3" stepping): the call's title, the caller and recording, the
 * summary and next step, details, the transcript. Done, Remind and Spam sit in the bottom bar, Call back is its button.
 * [order]: the list it was opened from (its order when it opened, so a call marked done stays steppable); null for no
 * stepping (opened from a contact or search).
 */
@Composable
fun CallPage(
    state: AppState,
    store: Store,
    callId: String,
    order: List<String>?,
    onStep: (String) -> Unit,
    onBack: (() -> Unit)?,
) {
    val call = state.call(callId)
    LaunchedEffect(callId, call != null) { call?.let(store::markRead) }
    val position = order?.indexOf(callId)?.takeIf { it >= 0 }
    var reminding by remember { mutableStateOf(false) }
    val platform = LocalPlatform.current
    val number = call?.let { Inbox.callBackNumber(it, state.contact(it)) }

    Scaffold(
        containerColor = pageColor(),
        topBar = {
            Column {
                TopAppBar(
                    title = {
                        if (position != null && order.size > 1) Text(stringResource(R.string.call_position, position + 1, order.size), Modifier.testTag("position"))
                    },
                    navigationIcon = {
                        onBack?.let { IconButton(it) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.common_back)) } }
                    },
                    actions = {
                        if (position != null && order.size > 1) {
                            IconButton({ onStep(order[position - 1]) }, enabled = position > 0) {
                                Icon(Icons.Outlined.KeyboardArrowUp, stringResource(R.string.call_previous))
                            }
                            IconButton({ onStep(order[position + 1]) }, enabled = position < order.size - 1, modifier = Modifier.testTag("next")) {
                                Icon(Icons.Outlined.KeyboardArrowDown, stringResource(R.string.call_next))
                            }
                        }
                        if (call != null && state.canWrite) CallMenu(call, store)
                    },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = pageColor()),
                )
                if (position != null && order.size > 1) {
                    LinearProgressIndicator(
                        progress = { (position + 1f) / order.size },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        gapSize = 0.dp,
                        drawStopIndicator = {},
                    )
                }
            }
        },
        bottomBar = {
            if (call != null && (state.canWrite || number != null)) {
                BottomAppBar(
                    actions = {
                        if (state.canWrite) {
                            if (call.isDone) {
                                IconButton({ store.markNotDone(call) }) { Icon(Icons.Outlined.Restore, stringResource(R.string.inbox_action_not_done)) }
                            } else {
                                IconButton({ store.markDone(call) }, Modifier.testTag("done")) { Icon(Icons.Outlined.Done, stringResource(R.string.inbox_action_done)) }
                            }
                            IconButton({ reminding = true }) { Icon(Icons.Outlined.Schedule, stringResource(R.string.inbox_action_remind)) }
                            if (call.outcome == "spam") {
                                IconButton({ store.markNotSpam(call) }) { Icon(Icons.AutoMirrored.Outlined.PhoneCallback, stringResource(R.string.inbox_action_not_spam)) }
                            } else {
                                IconButton({ store.markSpam(call) }) { Icon(Icons.Outlined.Block, stringResource(R.string.inbox_action_spam)) }
                            }
                        }
                    },
                    floatingActionButton = {
                        if (number != null) {
                            ExtendedFloatingActionButton(
                                onClick = { platform.dial(number) },
                                icon = { Icon(Icons.Outlined.Call, null) },
                                text = { Text(stringResource(R.string.inbox_row_call_back)) },
                                elevation = FloatingActionButtonDefaults.bottomAppBarFabElevation(),
                                containerColor = MaterialTheme.colorScheme.primary,
                                contentColor = MaterialTheme.colorScheme.onPrimary,
                                modifier = Modifier.testTag("callBack"),
                            )
                        }
                    },
                )
            }
        },
    ) { pad ->
        if (call == null) {
            EmptyNote(stringResource(R.string.call_not_found), Icons.Outlined.Call, Modifier.padding(pad))
        } else {
            CallContent(state, store, call, pad)
        }
    }
    if (reminding && call != null) RemindSheet(call, store) { reminding = false }
}

@Composable
private fun CallMenu(call: Call, store: Store) {
    var open by remember { mutableStateOf(false) }
    IconButton({ open = true }) { Icon(Icons.Outlined.MoreVert, stringResource(R.string.common_more)) }
    DropdownMenu(open, { open = false }) {
        if (!call.unread) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.inbox_row_mark_unread)) },
                leadingIcon = { Icon(Icons.Outlined.MarkEmailUnread, null) },
                onClick = { open = false; store.markUnread(call) },
            )
        }
    }
}

@Composable
private fun CallContent(state: AppState, store: Store, call: Call, pad: PaddingValues) {
    val contact = state.contact(call)
    val segments = state.segments[call.id].orEmpty()
    val status = Inbox.status(call, segments)
    val assistant = assistantName(state, call)
    // On a wide screen the call keeps a readable width, centred.
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    LazyColumn(
        Modifier.widthIn(max = 760.dp).fillMaxSize().testTag("callPage"),
        contentPadding = PaddingValues(top = pad.calculateTopPadding() + 8.dp, bottom = pad.calculateBottomPadding() + 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "head") { Header(call, status, assistant) }
        if (call.isLive && canJoinLive(state, store)) {
            item(key = "live") { Block { LiveControls(store, call, assistant) } }
        }
        item(key = "caller") {
            Block {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(callerName(call, contact), style = MaterialTheme.typography.titleMedium)
                        if (Inbox.contactName(contact) != null) {
                            Text(Format.phone(call.fromNumber), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    CallTags(call, status)
                }
                if (call.hasRecording) {
                    Spacer(Modifier.height(12.dp))
                    RecordingPlayer(call, store)
                }
            }
        }
        val summary = call.summary?.takeIf { it.isNotBlank() }
        if (summary != null || call.isLive || call.nextStep != null) {
            item(key = "summary") {
                Block {
                    Text(stringResource(R.string.call_summary), style = MaterialTheme.typography.titleSmall)
                    Text(
                        summary ?: stringResource(R.string.call_live_note, assistant),
                        Modifier.padding(top = 6.dp),
                        style = MaterialTheme.typography.bodyLarge,
                        color = if (summary == null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                    )
                    call.nextStep?.let { next -> NextStep(next) }
                }
            }
        }
        item(key = "details") { Details(state, call, contact) }
        if (segments.isNotEmpty()) {
            item(key = "transcript") {
                Block {
                    Text(stringResource(R.string.call_transcript), style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(8.dp))
                    Transcript(segments, assistant)
                }
            }
        }
    }
    }
}

/** The title and "Today, 9:41 AM · 2:48 · Answered by Maya". */
@Composable
private fun Header(call: Call, status: CallStatus, assistant: String) {
    Column(Modifier.padding(horizontal = 20.dp)) {
        Text(callTitle(call), style = MaterialTheme.typography.headlineMedium)
        val parts = buildList {
            add(callTime(call.startedAt))
            call.durationSec?.takeIf { !call.isLive && it > 0 }?.let { add(Format.duration(it)) }
            when {
                status == CallStatus.Outbound -> add(stringResource(R.string.call_outbound))
                call.answeredBy == "ai" -> add(stringResource(R.string.call_answered_by, assistant))
            }
        }
        Text(parts.joinToString(" · "), Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun NextStep(next: String) {
    val said = stringResource(R.string.call_said, stringResource(R.string.inbox_column_next_step), next)
    Surface(
        Modifier.padding(top = 12.dp).fillMaxWidth().semantics { contentDescription = said },
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceContainer,
    ) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.AutoMirrored.Outlined.ArrowForward, null, Modifier.size(20.dp))
            Spacer(Modifier.width(10.dp))
            Text(next, style = MaterialTheme.typography.titleSmall)
        }
    }
}

@Composable
private fun Details(state: AppState, call: Call, contact: Contact?) {
    val booking = state.bookings.firstOrNull { it.callId == call.id && it.status != "cancelled" }
    val earlier = state.calls.count { it.fromNumber == call.fromNumber && it.deletedAt == null }
    val rows = buildList {
        booking?.let { add(stringResource(R.string.call_booked) to Format.dateTime(it.startAt)) }
        contact?.address?.takeIf { it.isNotBlank() }?.let { add(stringResource(R.string.contacts_address) to it) }
        call.fields.forEach { add(it.label to it.value) }
        if (earlier > 1) add(stringResource(R.string.call_calls) to earlier.toString())
    }
    if (rows.isEmpty()) return
    Block {
        Text(stringResource(R.string.call_details), style = MaterialTheme.typography.titleSmall)
        rows.forEachIndexed { i, (label, value) ->
            if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Row(Modifier.padding(vertical = 10.dp)) {
                Text(label, Modifier.weight(0.4f), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(value, Modifier.weight(0.6f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            }
        }
    }
}

/** The transcript as messages: the assistant on the left in grey, the caller on the right in ink; events centred. */
@Composable
fun Transcript(segments: List<Segment>, assistant: String) {
    val you = stringResource(R.string.call_you)
    segments.forEach { line ->
        val fromUs = line.speaker == "agent" || line.speaker == "human"
        if (line.speaker == "system") {
            Text(line.text, Modifier.fillMaxWidth().padding(vertical = 4.dp), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            return@forEach
        }
        val who = if (line.speaker == "agent") assistant else if (line.speaker == "human") you else null
        val said = who?.let { stringResource(R.string.call_said, it, line.text) } ?: line.text
        Row(
            Modifier.fillMaxWidth().padding(vertical = 4.dp),
            horizontalArrangement = if (fromUs) Arrangement.Start else Arrangement.End,
        ) {
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = if (fromUs) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.primary,
                modifier = Modifier.widthIn(max = 320.dp).fillMaxWidth(0.85f).semantics { contentDescription = said },
            ) {
                Text(line.text, Modifier.padding(horizontal = 14.dp, vertical = 10.dp), style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
