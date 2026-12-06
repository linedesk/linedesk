package ai.linedesk.prototype.a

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
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/**
 * A: "Classic list". Gmail-like: a search pill on top, filter chips for the views, two-line rows with a
 * grey initials circle, swipe to finish, an extended FAB for a new call, a plain M3 navigation bar.
 */
object VariantA : Variant {
    override val key = "A"
    override val title = "Classic list"

    @Composable
    override fun Theme(dark: Boolean, content: @Composable () -> Unit) = BrandTheme(dark, content = content)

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
    NavigationBar(windowInsets = bottomInsets()) {
        Tab(selected == Screen.Inbox, "Inbox", if (selected == Screen.Inbox) Icons.Filled.Inbox else Icons.Outlined.Inbox, badge = "3") { nav.onTab(Screen.Inbox) }
        Tab(false, "Calendar", Icons.Outlined.CalendarMonth) {}
        Tab(selected == Screen.Contacts, "Contacts", Icons.Outlined.Contacts) { nav.onTab(Screen.Contacts) }
        Tab(selected == Screen.Settings, "Settings", Icons.Outlined.Settings) { nav.onTab(Screen.Settings) }
    }
}

@Composable
private fun RowScope.Tab(selected: Boolean, label: String, icon: ImageVector, badge: String? = null, onClick: () -> Unit) {
    NavigationBarItem(
        selected = selected,
        onClick = onClick,
        icon = {
            if (badge != null) BadgedBox(badge = { Badge(containerColor = LocalSignal.current.live, contentColor = LocalSignal.current.onLive) { Text(badge) } }) { Icon(icon, null) }
            else Icon(icon, null)
        },
        label = { Text(label) },
    )
}

@Composable
private fun SearchPill(hint: String) {
    Surface(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).height(56.dp),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        Row(Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = {}) { Icon(Icons.Filled.Menu, "Menu") }
            Text(hint, Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
            Initials(Demo.owner, Modifier.padding(end = 4.dp), size = 32.dp, container = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f))
        }
    }
}

@Composable
private fun Inbox(nav: Nav) {
    Scaffold(
        topBar = {
            Column(Modifier.background(MaterialTheme.colorScheme.surface).windowInsetsPadding(topInsets())) {
                SearchPill("Search calls")
                Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(true, {}, label = { Text("Needs you · 3") }, leadingIcon = { Icon(Icons.Outlined.Check, null, Modifier.size(18.dp)) })
                    FilterChip(false, {}, label = { Text("Handled") })
                    FilterChip(false, {}, label = { Text("Spam") })
                }
            }
        },
        bottomBar = { NavBar(Screen.Inbox, nav) },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = {},
                icon = { Icon(Icons.Outlined.Call, null) },
                text = { Text("New call") },
            )
        },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item { Label("Live now") }
            item { LiveRow(Demo.live) }
            item { Label("Needs you") }
            items(Demo.calls(View.NeedsYou).filter { !it.live }) { call ->
                SwipeRow(peek = if (call.id == "priya") 112.dp else 0.dp) { CallRow(call) { nav.onOpenCall(call) } }
            }
            item {
                Text(
                    "Nothing else needs you. Maya handled 12 calls today.",
                    Modifier.padding(horizontal = 24.dp, vertical = 20.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun Label(text: String) {
    Text(
        text,
        Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp),
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun LiveRow(call: Call) {
    val s = LocalSignal.current
    ListItem(
        leadingContent = {
            Box(Modifier.size(40.dp).clip(CircleShape).background(s.liveContainer), contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.Call, null, tint = s.live)
            }
        },
        headlineContent = { Text(call.caller, fontWeight = FontWeight.SemiBold) },
        supportingContent = { Text("Maya is on the call · ${call.duration}", color = s.live) },
        trailingContent = { OutlinedButton(onClick = {}) { Text("Listen") } },
    )
}

@Composable
private fun CallRow(call: Call, onClick: () -> Unit) {
    val strong = if (call.unread) FontWeight.Bold else FontWeight.Normal
    Row(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Initials(call.caller)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(call.caller, style = MaterialTheme.typography.titleMedium, fontWeight = strong, maxLines = 1)
                if (call.calls > 1) Text("  ${call.calls}", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.weight(1f))
                Text(call.time, style = MaterialTheme.typography.labelMedium, fontWeight = strong, color = if (call.unread) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(call.issue, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = if (call.unread) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (call.unread) UnreadDot(Modifier.padding(start = 8.dp))
            }
            Text(call.nextStep, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (call.urgent) UrgentLabel(Modifier.padding(top = 6.dp), filled = true)
        }
    }
}

@Composable
private fun CallPage(call: Call, nav: Nav) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = { IconButton(nav.onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    IconButton({}) { Icon(Icons.Outlined.Schedule, "Remind") }
                    IconButton({}) { Icon(Icons.Outlined.Done, "Done") }
                    IconButton({}) { Icon(Icons.Outlined.MoreVert, "More") }
                },
                windowInsets = topInsets(),
            )
        },
        bottomBar = {
            Surface(color = MaterialTheme.colorScheme.surfaceContainer) {
                Row(
                    Modifier.fillMaxWidth().windowInsetsPadding(bottomInsets()).padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button({}, Modifier.weight(1.3f)) { Icon(Icons.Outlined.Call, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text("Call back") }
                    OutlinedButton({}, Modifier.weight(1f)) { Text("Remind") }
                    OutlinedButton({}, Modifier.weight(1f)) { Text("Done") }
                }
            }
        },
        contentWindowInsets = appInsets(),
    ) { pad ->
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(call.issue, Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall)
                if (call.urgent) UrgentLabel(filled = true)
            }
            Spacer(Modifier.height(16.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Initials(call.caller)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(call.caller, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text("${call.number} · ${call.address}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Text(
                "${call.day} ${call.time} · ${call.duration} · Answered by Maya",
                Modifier.padding(top = 8.dp),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(16.dp))
            Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainer) {
                Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    FilledIconButton({}) { Icon(Icons.Filled.PlayArrow, "Play") }
                    Spacer(Modifier.width(8.dp))
                    Waveform(0.31f, Modifier.weight(1f).height(32.dp))
                    Spacer(Modifier.width(12.dp))
                    Text("0:52 / ${call.duration}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(8.dp))
                }
            }
            Heading("Summary")
            Text(call.summary, style = MaterialTheme.typography.bodyLarge)
            Spacer(Modifier.height(16.dp))
            Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainerLow, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.Flag, null)
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text("Next step", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(call.nextStep, style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
            Heading("Transcript")
            Demo.transcript.forEach { line ->
                Row(Modifier.padding(vertical = 6.dp)) {
                    Text(
                        if (line.assistant) "Maya" else call.caller.substringBefore(" "),
                        Modifier.width(64.dp),
                        style = MaterialTheme.typography.labelLarge,
                        color = if (line.assistant) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                    )
                    Text(line.text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun Heading(text: String) {
    Text(text, Modifier.padding(top = 24.dp, bottom = 8.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Contacts(nav: Nav) {
    Scaffold(
        topBar = { Box(Modifier.background(MaterialTheme.colorScheme.surface).windowInsetsPadding(topInsets())) { SearchPill("Search contacts") } },
        bottomBar = { NavBar(Screen.Contacts, nav) },
        floatingActionButton = { ExtendedFloatingActionButton(onClick = {}, icon = { Icon(Icons.Outlined.PersonAdd, null) }, text = { Text("New contact") }) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item { Label("${Demo.contacts.size} contacts") }
            val byLetter = Demo.contacts.groupBy { it.name.first() }
            byLetter.forEach { (letter, people) ->
                people.forEachIndexed { i, c ->
                    item {
                        Row(Modifier.fillMaxWidth().clickable {}.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(if (i == 0) letter.toString() else "", Modifier.width(56.dp).padding(start = 24.dp), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Initials(c.name)
                            Spacer(Modifier.width(16.dp))
                            Column(Modifier.weight(1f)) {
                                Text(c.name, style = MaterialTheme.typography.bodyLarge)
                                Text("${c.kind} · ${c.detail}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Spacer(Modifier.width(16.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Settings(nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = {
            LargeTopAppBar(
                title = { Text("Settings") },
                actions = { IconButton({}) { Icon(Icons.Outlined.Search, "Search settings") } },
                windowInsets = topInsets(),
                scrollBehavior = scroll,
            )
        },
        bottomBar = { NavBar(Screen.Settings, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item { Group("Business") }
            item { Setting(Icons.Outlined.Storefront, Demo.business, "${Demo.city} · ${Demo.owner}, owner") }
            item { Setting(Icons.Outlined.Schedule, "Business hours", "Mon–Fri 7 AM – 6 PM · Sat 8 AM – noon") }
            item { Group("Assistant") }
            item { Setting(Icons.Outlined.SupportAgent, "Maya", "Voice Ava · answers every call") }
            item { Setting(Icons.Outlined.CalendarMonth, "Calendar", "Google · Brightwater Jobs") }
            item { Setting(Icons.Outlined.Dialpad, "Phone number", Demo.number) }
            item { Group("Call rules") }
            item { Setting(Icons.Outlined.FiberManualRecord, "Recording notice", "Maya says the call is recorded", switch = true) }
            item { Setting(Icons.Outlined.Info, "AI disclosure", "Maya says she is an AI assistant", switch = true) }
            item { Group("Notifications") }
            item { Setting(Icons.Outlined.Notifications, "Urgent calls", "Ring and notify at once", switch = true) }
            item { Setting(Icons.Outlined.Summarize, "Daily summary", "6 PM, by email", switch = false) }
        }
    }
}

@Composable
private fun Group(text: String) {
    Text(text, Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
}

@Composable
private fun Setting(icon: ImageVector, title: String, sub: String, switch: Boolean? = null) {
    ListItem(
        leadingContent = { Icon(icon, null) },
        headlineContent = { Text(title) },
        supportingContent = { Text(sub) },
        trailingContent = switch?.let { { Switch(checked = it, onCheckedChange = {}) } },
    )
}
