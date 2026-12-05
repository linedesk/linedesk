package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.Format
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.InboxView
import ai.linedesk.app.store.AppState
import ai.linedesk.app.store.Store
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Done
import androidx.compose.material.icons.outlined.DoneAll
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Unsubscribe
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MediumFlexibleTopAppBar
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The three views the segmented buttons show; Reminders and Done are in the menu. */
private val segments = listOf(InboxView.All, InboxView.You, InboxView.Ai, InboxView.Spam)

/**
 * The inbox (version B "Cards"): a medium app bar, segmented views, every call a raised card with its own actions; a
 * swipe towards the start marks it done, towards the end reminds later; pull to refresh.
 */
@Composable
fun InboxScreen(
    state: AppState,
    store: Store,
    view: InboxView,
    onView: (InboxView) -> Unit,
    selected: String?,
    onOpen: (Call, List<String>) -> Unit,
    onSearch: () -> Unit,
    onAccount: () -> Unit,
    bottomBar: @Composable () -> Unit,
) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    val assistant = assistantName(state)
    val calls = remember(state.calls, view) { Inbox.list(state.calls, view) }
    val counts = remember(state.calls) { Inbox.counts(state.calls) }
    var reminding by remember { mutableStateOf<Call?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        containerColor = pageColor(),
        topBar = {
            MediumFlexibleTopAppBar(
                title = { Text(if (view in segments) stringResource(R.string.tab_inbox) else viewTitle(view, assistant)) },
                subtitle = {
                    Text(pluralStringResource(R.plurals.inbox_answered_today, Inbox.answeredToday(state.calls), assistant, Inbox.answeredToday(state.calls)))
                },
                actions = {
                    IconButton(onSearch) { Icon(Icons.Outlined.Search, stringResource(R.string.tab_search)) }
                    ViewsMenu(view, counts, onView)
                    AccountButton(state, onAccount)
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = pageColor(), scrolledContainerColor = pageColor()),
                scrollBehavior = scroll,
            )
        },
        bottomBar = bottomBar,
    ) { pad ->
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                refreshing = true
                scope.launch {
                    store.refresh()
                    refreshing = false
                }
            },
            modifier = Modifier.padding(top = pad.calculateTopPadding()).fillMaxSize(),
        ) {
            LazyColumn(
                Modifier.fillMaxSize().testTag("inbox"),
                contentPadding = PaddingValues(bottom = pad.calculateBottomPadding() + 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "segments") {
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                        segments.forEachIndexed { i, v ->
                            SegmentedButton(
                                selected = view == v,
                                onClick = { onView(v) },
                                shape = SegmentedButtonDefaults.itemShape(i, segments.size),
                                modifier = Modifier.testTag("view-${v.name}"),
                            ) {
                                val name = when (v) {
                                    InboxView.Ai -> stringResource(R.string.inbox_view_ai_short)
                                    else -> viewTitle(v, assistant)
                                }
                                Text(stringResource(R.string.inbox_view_count, name, counts[v] ?: 0), maxLines = 1)
                            }
                        }
                    }
                }
                if (state.offline) item(key = "offline") { OfflineNote(state.waiting) }
                items(calls, key = { it.id }) { call ->
                    val order = calls.map { it.id }
                    Box(Modifier.padding(horizontal = 16.dp).animateItem()) {
                        if (call.isLive) {
                            LiveCard(state, store, call) { onOpen(call, order) }
                        } else {
                            SwipeCard(
                                shape = MaterialTheme.shapes.large,
                                onDone = if (state.canWrite) ({ if (call.isDone) store.markNotDone(call) else store.markDone(call) }) else null,
                                onRemind = if (state.canWrite) ({ reminding = call }) else null,
                            ) {
                                CallCard(state, store, call, selected = call.id == selected, onRemind = { reminding = call }) { onOpen(call, order) }
                            }
                        }
                    }
                }
                if (calls.isEmpty()) {
                    item(key = "empty") {
                        if (!state.loaded && !state.offline) {
                            Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                        } else {
                            EmptyNote(viewEmpty(view, assistant), viewIcon(view))
                        }
                    }
                }
            }
        }
    }
    reminding?.let { call -> RemindSheet(call, store) { reminding = null } }
}

fun viewIcon(view: InboxView): ImageVector = when (view) {
    InboxView.All -> Icons.Outlined.Inbox
    InboxView.You -> Icons.Outlined.Inbox
    InboxView.Ai -> Icons.Outlined.CheckCircle
    InboxView.Spam -> Icons.Outlined.Unsubscribe
    InboxView.Reminders -> Icons.Outlined.Schedule
    InboxView.Done -> Icons.Outlined.DoneAll
}

@Composable
private fun ViewsMenu(view: InboxView, counts: Map<InboxView, Int>, onView: (InboxView) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton({ open = true }, Modifier.testTag("views")) { Icon(Icons.Outlined.MoreVert, stringResource(R.string.inbox_views)) }
        DropdownMenu(open, { open = false }) {
            listOf(InboxView.Reminders, InboxView.Done).forEach { v ->
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.inbox_view_count, viewTitle(v, ""), counts[v] ?: 0)) },
                    leadingIcon = { Icon(viewIcon(v), null) },
                    trailingIcon = if (v == view) ({ Icon(Icons.Outlined.Done, null) }) else null,
                    onClick = {
                        open = false
                        onView(v)
                    },
                )
            }
        }
    }
}

/** The signed-in person's initials (no photo): opens Settings. */
@Composable
fun AccountButton(state: AppState, onClick: () -> Unit) {
    Surface(onClick = onClick, Modifier.padding(end = 12.dp).size(32.dp), shape = MaterialTheme.shapes.extraLarge, color = MaterialTheme.colorScheme.surfaceContainerHighest) {
        Box(contentAlignment = Alignment.Center) {
            Text(Format.initials(state.user?.name), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Medium)
        }
    }
}

@Composable
fun OfflineNote(waiting: Int) {
    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerHighest) {
        Text(
            if (waiting > 0) stringResource(R.string.offline_waiting, waiting) else stringResource(R.string.offline_banner),
            Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

/** A call in progress: green container, "Maya is on a call", the caller and its running time. */
@Composable
private fun LiveCard(state: AppState, store: Store, call: Call, onClick: () -> Unit) {
    val s = LocalSignal.current
    Surface(onClick = onClick, modifier = Modifier.fillMaxWidth().testTag("call-${call.id}"), shape = MaterialTheme.shapes.large, color = s.liveContainer) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            LiveTag()
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.live_on_a_call, assistantName(state, call)), style = MaterialTheme.typography.titleSmall)
                LiveLine(state, call)
            }
            if (canJoinLive(state, store)) LiveIcons(store, call, assistantName(state, call))
            else Icon(Icons.Outlined.ChevronRight, null)
        }
    }
}

/** "Sarah Whitfield · 0:37", counting. */
@Composable
fun LiveLine(state: AppState, call: Call) {
    val now = rememberNow()
    Text(
        stringResource(R.string.live_caller_and_time, callerName(call, state.contact(call)), Format.duration(((now - call.startedAt.toEpochMilli()) / 1000).toInt())),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun CallCard(state: AppState, store: Store, call: Call, selected: Boolean, onRemind: () -> Unit, onClick: () -> Unit) {
    val platform = LocalPlatform.current
    val contact = state.contact(call)
    val status = Inbox.status(call, state.segments[call.id].orEmpty())
    val repeats = remember(call, state.calls) { Inbox.repeats(call, state.calls) }
    val number = Inbox.callBackNumber(call, contact)
    ElevatedCard(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().testTag("call-${call.id}"),
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.elevatedCardColors(containerColor = if (selected) MaterialTheme.colorScheme.surfaceContainerHighest else cardColor()),
        elevation = CardDefaults.elevatedCardElevation(defaultElevation = 1.dp),
    ) {
        Column(Modifier.padding(start = 20.dp, end = 12.dp, top = 16.dp, bottom = 12.dp)) {
            Row(Modifier.padding(end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (call.unread) {
                    UnreadDot()
                    Spacer(Modifier.width(8.dp))
                }
                Text(cardMeta(call), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.weight(1f))
                CallTags(call, status)
                if (repeats > 1) {
                    Spacer(Modifier.width(8.dp))
                    Text(pluralStringResource(R.plurals.inbox_repeats, repeats, repeats), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Text(
                callTitle(call),
                Modifier.padding(top = 8.dp, end = 8.dp),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = if (call.unread) FontWeight.SemiBold else FontWeight.Normal,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(callerName(call, contact), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            call.summary?.takeIf { it.isNotBlank() }?.let {
                Text(it, Modifier.padding(top = 8.dp, end = 8.dp), style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (state.canWrite || number != null) {
                Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (number != null) {
                        Button({ platform.dial(number) }, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) {
                            Icon(Icons.Outlined.Call, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.inbox_row_call_back))
                        }
                        Spacer(Modifier.width(8.dp))
                    }
                    if (state.canWrite) {
                        OutlinedButton(
                            { if (call.isDone) store.markNotDone(call) else store.markDone(call) },
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.testTag("done-${call.id}"),
                        ) {
                            Text(stringResource(if (call.isDone) R.string.inbox_action_not_done else R.string.inbox_action_done))
                        }
                        Spacer(Modifier.weight(1f))
                        IconButton(onRemind) { Icon(Icons.Outlined.Schedule, stringResource(R.string.inbox_action_remind)) }
                    }
                }
            }
        }
    }
}

/** "9:41 AM · 2:48", or when a reminder brings it back. */
@Composable
private fun cardMeta(call: Call): String {
    val at = call.reminderAt
    if (at != null && Inbox.hasReminder(call)) return stringResource(R.string.inbox_row_reminder, Format.weekdayTime(at))
    val time = listTime(call.startedAt)
    val length = call.durationSec?.takeIf { !call.isLive && it > 0 }?.let(Format::duration)
    return if (length != null) "$time · $length" else time
}
