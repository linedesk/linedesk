package ai.linedesk.prototype.c

import ai.linedesk.prototype.demo.Call
import ai.linedesk.prototype.demo.Demo
import ai.linedesk.prototype.demo.View
import ai.linedesk.prototype.ui.*
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * C: "Triage". Dense and fast, one decision at a time: tabs with counts, one-line rows, an extended FAB that
 * walks through what needs you; a call shows "1 of 3" with up/down and all actions in a bottom bar at the thumb.
 */
object VariantC : Variant {
    override val key = "C"
    override val title = "Triage"

    private val base = Typography()
    private val type = base.copy(
        titleLarge = base.titleLarge.copy(fontSize = 20.sp, lineHeight = 26.sp),
        bodyLarge = base.bodyLarge.copy(fontSize = 15.sp, lineHeight = 21.sp),
        bodyMedium = base.bodyMedium.copy(fontSize = 13.sp, lineHeight = 18.sp),
    )

    @Composable
    override fun Theme(dark: Boolean, content: @Composable () -> Unit) =
        BrandTheme(dark, typography = type, shapes = Shapes(small = RoundedCornerShape(8.dp), medium = RoundedCornerShape(12.dp)), content = content)

    @Composable
    override fun Screen(screen: Screen, nav: Nav) = when (screen) {
        Screen.Inbox -> Inbox(nav)
        Screen.Call -> CallPage(Demo.sarah, nav)
        Screen.Contacts -> Contacts(nav)
        Screen.Settings -> Settings(nav)
    }
}

@Composable
private fun NavBar(selected: Screen, nav: Nav) {
    ShortNavigationBar(windowInsets = bottomInsets()) {
        ShortNavigationBarItem(selected == Screen.Inbox, { nav.onTab(Screen.Inbox) }, icon = { Icon(if (selected == Screen.Inbox) Icons.Filled.Inbox else Icons.Outlined.Inbox, null) }, label = { Text("Inbox") })
        ShortNavigationBarItem(false, {}, icon = { Icon(Icons.Outlined.CalendarMonth, null) }, label = { Text("Calendar") })
        ShortNavigationBarItem(selected == Screen.Contacts, { nav.onTab(Screen.Contacts) }, icon = { Icon(Icons.Outlined.Contacts, null) }, label = { Text("Contacts") })
        ShortNavigationBarItem(selected == Screen.Settings, { nav.onTab(Screen.Settings) }, icon = { Icon(Icons.Outlined.Settings, null) }, label = { Text("Settings") })
    }
}

@Composable
private fun Bar(title: String, nav: Nav? = null, actions: @Composable RowScope.() -> Unit = {}) {
    TopAppBar(
        title = { Text(title, fontWeight = FontWeight.SemiBold) },
        navigationIcon = { if (nav != null) IconButton(nav.onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
        actions = actions,
        windowInsets = topInsets(),
    )
}

@Composable
private fun Inbox(nav: Nav) {
    Scaffold(
        topBar = {
            Column(Modifier.background(MaterialTheme.colorScheme.surface)) {
                Bar("Inbox") {
                    IconButton({}) { Icon(Icons.Outlined.Search, "Search") }
                    IconButton({}) { Icon(Icons.Outlined.FilterList, "Filter") }
                }
                PrimaryTabRow(selectedTabIndex = 0, containerColor = MaterialTheme.colorScheme.surface) {
                    listOf("Needs you" to 3, "Handled" to 12, "Spam" to 2).forEachIndexed { i, (label, n) ->
                        Tab(selected = i == 0, onClick = {}, text = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(label)
                                Spacer(Modifier.width(6.dp))
                                Text("$n", style = MaterialTheme.typography.labelSmall, modifier = Modifier.clip(CircleShape).background(if (i == 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHighest).padding(horizontal = 6.dp, vertical = 1.dp), color = if (i == 0) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        })
                    }
                }
            }
        },
        bottomBar = { NavBar(Screen.Inbox, nav) },
        floatingActionButton = {
            ExtendedFloatingActionButton(onClick = { nav.onOpenCall(Demo.sarah) }, icon = { Icon(Icons.Outlined.PlayArrow, null) }, text = { Text("Go through 3") })
        },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item {
                Text("3 need you · oldest 1 h 11 min", Modifier.padding(horizontal = 16.dp, vertical = 10.dp), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item { DenseLive(Demo.live) }
            items(Demo.calls(View.NeedsYou).filter { !it.live }) { call ->
                SwipeRow(peek = if (call.id == "linda") 96.dp else 0.dp) { Dense(call) { nav.onOpenCall(call) } }
                HorizontalDivider(Modifier.padding(start = 32.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            }
            item {
                Text("Earlier, handled by Maya", Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items(Demo.calls(View.Handled)) { call ->
                Dense(call) {}
            }
        }
    }
}

@Composable
private fun DenseLive(call: Call) {
    val s = LocalSignal.current
    Row(Modifier.fillMaxWidth().background(s.liveContainer).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        UnreadDot()
        Spacer(Modifier.width(8.dp))
        Text("Live", color = s.live, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.width(8.dp))
        Text("Maya · ${call.caller} · ${call.duration}", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        TextButton({}, contentPadding = PaddingValues(horizontal = 8.dp)) { Text("Listen") }
    }
}

@Composable
private fun Dense(call: Call, onClick: () -> Unit) {
    val strong = call.unread
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.width(16.dp).padding(top = 6.dp)) { if (strong) UnreadDot() }
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (call.urgent) { UrgentLabel(); Spacer(Modifier.width(6.dp)) }
                Text(call.issue, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, fontWeight = if (strong) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(if (call.day == "Today") call.time else call.day, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(
                buildString {
                    append(call.caller)
                    if (call.calls > 1) append(" (${call.calls})")
                    append(" · ")
                    append(call.outcome ?: call.nextStep)
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun CallPage(call: Call, nav: Nav) {
    Scaffold(
        topBar = {
            Bar("1 of 3", nav) {
                IconButton({}, enabled = false) { Icon(Icons.Outlined.KeyboardArrowUp, "Previous") }
                IconButton({}) { Icon(Icons.Outlined.KeyboardArrowDown, "Next") }
                IconButton({}) { Icon(Icons.Outlined.MoreVert, "More") }
            }
        },
        bottomBar = {
            FlexibleBottomAppBar(windowInsets = bottomInsets(), horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(horizontal = 12.dp)) {
                Action(Icons.Outlined.Schedule, "Remind")
                Button({}, Modifier.weight(1f).height(56.dp)) { Icon(Icons.Outlined.Call, null); Spacer(Modifier.width(8.dp)); Text("Call back", style = MaterialTheme.typography.titleMedium) }
                Action(Icons.Outlined.Done, "Done")
            }
        },
        contentWindowInsets = appInsets(),
    ) { pad ->
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
            LinearProgressIndicator(progress = { 1f / 3f }, Modifier.fillMaxWidth().padding(bottom = 12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                UrgentLabel(filled = true)
                Spacer(Modifier.width(8.dp))
                Text("${call.time} · ${call.duration} · Answered by Maya", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(call.issue, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
            Text("${call.caller} · ${call.number}", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Fact("Next step", call.nextStep, emphasis = true)
            Fact("Address", call.address ?: "")
            Fact("Summary", call.summary)
            Row(Modifier.padding(vertical = 12.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(6.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton({}) { Icon(Icons.Filled.PlayArrow, "Play") }
                Waveform(0.31f, Modifier.weight(1f).height(24.dp))
                Spacer(Modifier.width(8.dp))
                Text("1×", style = MaterialTheme.typography.labelMedium)
                Spacer(Modifier.width(12.dp))
            }
            Demo.transcript.forEach { line ->
                Text(
                    (if (line.assistant) "Maya  " else "Sarah  ") + line.text,
                    Modifier.padding(vertical = 3.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (line.assistant) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                )
            }
            Text("Swipe left for Done, right for Remind", Modifier.padding(vertical = 16.dp), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
        }
    }
}

@Composable
private fun RowScope.Action(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String) {
    OutlinedButton({}, Modifier.height(56.dp), contentPadding = PaddingValues(horizontal = 16.dp)) {
        Icon(icon, null, Modifier.size(20.dp)); Spacer(Modifier.width(6.dp)); Text(label)
    }
}

@Composable
private fun Fact(label: String, value: String, emphasis: Boolean = false) {
    Row(Modifier.padding(top = 12.dp)) {
        Text(label, Modifier.width(88.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, Modifier.weight(1f), style = if (emphasis) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun Heads(vararg cols: Pair<String, Float>) {
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow).padding(horizontal = 16.dp, vertical = 8.dp)) {
        cols.forEach { (t, w) -> Text(t, Modifier.weight(w), style = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium), color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

@Composable
private fun Contacts(nav: Nav) {
    Scaffold(
        topBar = {
            Bar("Contacts · ${Demo.contacts.size}") {
                IconButton({}) { Icon(Icons.Outlined.Search, "Search") }
                IconButton({}) { Icon(Icons.Outlined.PersonAdd, "New contact") }
            }
        },
        bottomBar = { NavBar(Screen.Contacts, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item { Heads("Name" to 1.6f, "Last call" to 0.8f, "Calls" to 0.4f) }
            items(Demo.contacts) { c ->
                Row(Modifier.fillMaxWidth().clickable {}.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1.6f)) {
                        Text(c.name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                        Text("${c.kind} · ${c.detail}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text(c.lastCall, Modifier.weight(0.8f), style = MaterialTheme.typography.bodyMedium)
                    Text("${c.calls}", Modifier.weight(0.4f), style = MaterialTheme.typography.bodyMedium)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            }
        }
    }
}

@Composable
private fun Settings(nav: Nav) {
    Scaffold(
        topBar = { Bar("Settings") { IconButton({}) { Icon(Icons.Outlined.Search, "Search") } } },
        bottomBar = { NavBar(Screen.Settings, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            val groups = listOf(
                "Business" to listOf("Name" to Demo.business, "City" to Demo.city, "Owner" to Demo.owner, "Hours" to "Mon–Fri 7–6, Sat 8–12"),
                "Assistant" to listOf("Name" to "Maya", "Voice" to "Ava", "Number" to Demo.number, "Calendar" to "Google · Jobs"),
                "Call rules" to listOf("Recording notice" to "On", "AI disclosure" to "On", "Urgent calls" to "Ring Mike", "Spam" to "Hang up"),
                "Notifications" to listOf("Urgent" to "At once", "Summary" to "Daily, 6 PM"),
            )
            groups.forEach { (title, rows) ->
                item { Heads(title to 1f) }
                rows.forEach { (k, v) ->
                    item {
                        Row(Modifier.fillMaxWidth().clickable {}.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(k, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                            Text(v, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                            Icon(Icons.Outlined.ChevronRight, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.outline)
                        }
                    }
                }
            }
        }
    }
}
