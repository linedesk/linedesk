package ai.linedesk.prototype.b

import ai.linedesk.prototype.demo.Call
import ai.linedesk.prototype.demo.Demo
import ai.linedesk.prototype.demo.View
import ai.linedesk.prototype.ui.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.filled.Inbox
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
 * B: "Cards". Pixel / Google Home feel: a medium collapsing app bar, a segmented button for the views, every
 * call a raised card with its own actions; the call page is a stack of cards with a bottom app bar and a FAB;
 * settings in the rounded, grouped style of Android 16 Settings.
 */
object VariantB : Variant {
    override val key = "B"
    override val title = "Cards"

    private val shapes = Shapes(
        small = RoundedCornerShape(12.dp),
        medium = RoundedCornerShape(20.dp),
        large = RoundedCornerShape(28.dp),
    )

    @Composable
    override fun Theme(dark: Boolean, content: @Composable () -> Unit) = BrandTheme(dark, shapes = shapes, content = content)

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
    NavigationBar(windowInsets = bottomInsets(), containerColor = MaterialTheme.colorScheme.surfaceContainer) {
        NavigationBarItem(selected == Screen.Inbox, { nav.onTab(Screen.Inbox) }, icon = { BadgedBox(badge = { Badge(containerColor = LocalSignal.current.live, contentColor = LocalSignal.current.onLive) }) { Icon(if (selected == Screen.Inbox) Icons.Filled.Inbox else Icons.Outlined.Inbox, null) } }, label = { Text("Inbox") })
        NavigationBarItem(false, {}, icon = { Icon(Icons.Outlined.CalendarMonth, null) }, label = { Text("Calendar") })
        NavigationBarItem(selected == Screen.Contacts, { nav.onTab(Screen.Contacts) }, icon = { Icon(Icons.Outlined.Contacts, null) }, label = { Text("Contacts") })
        NavigationBarItem(selected == Screen.Settings, { nav.onTab(Screen.Settings) }, icon = { Icon(Icons.Outlined.Settings, null) }, label = { Text("Settings") })
    }
}

/** Cards lift off a tonal page (surfaceContainer) as white surfaces with a soft shadow, as in the web app. */
@Composable
private fun page() = MaterialTheme.colorScheme.surfaceContainer

@Composable
private fun card() = MaterialTheme.colorScheme.surfaceContainerLowest

@Composable
private fun Inbox(nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        containerColor = page(),
        topBar = {
            MediumFlexibleTopAppBar(
                title = { Text("Inbox") },
                subtitle = { Text(Demo.business) },
                actions = {
                    IconButton({}) { Icon(Icons.Outlined.Search, "Search") }
                    Initials(Demo.owner, Modifier.padding(end = 12.dp), size = 32.dp)
                },
                windowInsets = topInsets(),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = page(), scrolledContainerColor = page()),
                scrollBehavior = scroll,
            )
        },
        bottomBar = { NavBar(Screen.Inbox, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                    listOf("Needs you 3", "Handled 12", "Spam 2").forEachIndexed { i, label ->
                        SegmentedButton(selected = i == 0, onClick = {}, shape = SegmentedButtonDefaults.itemShape(i, 3)) { Text(label) }
                    }
                }
            }
            item { LiveCard(Demo.live) }
            items(Demo.calls(View.NeedsYou).filter { !it.live }) { call ->
                Box(Modifier.padding(horizontal = 16.dp)) {
                    SwipeRow(shape = MaterialTheme.shapes.large) { CallCard(call) { nav.onOpenCall(call) } }
                }
            }
        }
    }
}

@Composable
private fun LiveCard(call: Call) {
    val s = LocalSignal.current
    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.large, color = s.liveContainer) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            LiveLabel(text = "Live")
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Maya is talking to ${call.caller}", style = MaterialTheme.typography.titleSmall)
                Text("${call.summary} · ${call.duration}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            FilledTonalIconButton({}) { Icon(Icons.Outlined.Headphones, "Listen") }
        }
    }
}

@Composable
private fun CallCard(call: Call, onClick: () -> Unit) {
    ElevatedCard(onClick = onClick, shape = MaterialTheme.shapes.large, colors = CardDefaults.elevatedCardColors(containerColor = card()), elevation = CardDefaults.elevatedCardElevation(defaultElevation = 1.dp)) {
        Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (call.unread) { UnreadDot(); Spacer(Modifier.width(8.dp)) }
                Text("${call.time} · ${call.duration}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.weight(1f))
                if (call.urgent) UrgentLabel(filled = true)
                if (call.calls > 1) Text("${call.calls} calls", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(call.issue, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleLarge)
            Text(call.caller, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(call.summary, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Button({}, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) { Icon(Icons.Outlined.Call, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text("Call back") }
                Spacer(Modifier.width(8.dp))
                OutlinedButton({}) { Text("Done") }
                Spacer(Modifier.weight(1f))
                IconButton({}) { Icon(Icons.Outlined.Schedule, "Remind") }
            }
        }
    }
}

@Composable
private fun CallPage(call: Call, nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        containerColor = page(),
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text(call.issue) },
                subtitle = { Text("${call.day} ${call.time} · ${call.duration} · Answered by Maya") },
                navigationIcon = { IconButton(nav.onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { IconButton({}) { Icon(Icons.Outlined.MoreVert, "More") } },
                windowInsets = topInsets(),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = page(), scrolledContainerColor = page()),
                scrollBehavior = scroll,
            )
        },
        bottomBar = {
            BottomAppBar(
                actions = {
                    IconButton({}) { Icon(Icons.Outlined.Done, "Done") }
                    IconButton({}) { Icon(Icons.Outlined.Schedule, "Remind") }
                    IconButton({}) { Icon(Icons.Outlined.PersonAddAlt, "Assign") }
                    IconButton({}) { Icon(Icons.Outlined.Block, "Spam") }
                },
                floatingActionButton = {
                    ExtendedFloatingActionButton(onClick = {}, icon = { Icon(Icons.Outlined.Call, null) }, text = { Text("Call back") }, elevation = FloatingActionButtonDefaults.bottomAppBarFabElevation())
                },
                windowInsets = bottomInsets(),
            )
        },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Block {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Initials(call.caller, size = 44.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(call.caller, style = MaterialTheme.typography.titleMedium)
                            Text(call.number, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        UrgentLabel(filled = true)
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        FilledIconButton({}, Modifier.size(48.dp)) { Icon(Icons.Filled.PlayArrow, "Play") }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Waveform(0.31f, Modifier.fillMaxWidth().height(28.dp))
                            Row { Text("0:52", style = MaterialTheme.typography.labelSmall); Spacer(Modifier.weight(1f)); Text(call.duration, style = MaterialTheme.typography.labelSmall) }
                        }
                    }
                }
            }
            item {
                Block {
                    Text("Summary", style = MaterialTheme.typography.titleSmall)
                    Text(call.summary, Modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodyLarge)
                    Surface(Modifier.padding(top = 12.dp).fillMaxWidth(), shape = MaterialTheme.shapes.small, color = MaterialTheme.colorScheme.surfaceContainer) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowForward, null, Modifier.size(20.dp))
                            Spacer(Modifier.width(10.dp))
                            Text(call.nextStep, style = MaterialTheme.typography.titleSmall)
                        }
                    }
                }
            }
            item {
                Block {
                    Text("Transcript", style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(8.dp))
                    Demo.transcript.take(4).forEach { line ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = if (line.assistant) Arrangement.Start else Arrangement.End) {
                            Surface(
                                shape = RoundedCornerShape(18.dp),
                                color = if (line.assistant) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.primary,
                                modifier = Modifier.fillMaxWidth(0.82f),
                            ) {
                                Text(line.text, Modifier.padding(horizontal = 14.dp, vertical = 10.dp), style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Block(content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.large, color = card(), shadowElevation = 1.dp) {
        Column(Modifier.padding(16.dp), content = content)
    }
}

/** Android 16 Settings grouping: items in one group share a container, only the group's ends are fully round. */
private fun groupShape(i: Int, n: Int): RoundedCornerShape {
    val big = 24.dp
    val small = 4.dp
    return RoundedCornerShape(
        topStart = if (i == 0) big else small, topEnd = if (i == 0) big else small,
        bottomStart = if (i == n - 1) big else small, bottomEnd = if (i == n - 1) big else small,
    )
}

@Composable
private fun GroupItem(i: Int, n: Int, content: @Composable () -> Unit) {
    Surface(Modifier.padding(horizontal = 16.dp, vertical = 1.dp).fillMaxWidth(), shape = groupShape(i, n), color = card()) { content() }
}

@Composable
private fun Contacts(nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        containerColor = page(),
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text("Contacts") },
                subtitle = { Text("${Demo.contacts.size} people and companies") },
                actions = { IconButton({}) { Icon(Icons.Outlined.Search, "Search") }; IconButton({}) { Icon(Icons.Outlined.FileUpload, "Import") } },
                windowInsets = topInsets(),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = page(), scrolledContainerColor = page()),
                scrollBehavior = scroll,
            )
        },
        bottomBar = { NavBar(Screen.Contacts, nav) },
        floatingActionButton = { FloatingActionButton({}) { Icon(Icons.Outlined.PersonAdd, "New contact") } },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            val n = Demo.contacts.size
            itemsIndexed(Demo.contacts) { i, c ->
                GroupItem(i, n) {
                    ListItem(
                        colors = ListItemDefaults.colors(containerColor = card()),
                        leadingContent = { Initials(c.name) },
                        headlineContent = { Text(c.name) },
                        supportingContent = { Text(c.detail, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        trailingContent = { Text(c.kind, style = MaterialTheme.typography.labelMedium) },
                    )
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
        containerColor = page(),
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text("Settings") },
                windowInsets = topInsets(),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = page(), scrolledContainerColor = page()),
                scrollBehavior = scroll,
            )
        },
        bottomBar = { NavBar(Screen.Settings, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item {
                Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = RoundedCornerShape(28.dp), color = card()) {
                    Row(Modifier.padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
                        Initials(Demo.business, size = 56.dp)
                        Spacer(Modifier.width(16.dp))
                        Column(Modifier.weight(1f)) {
                            Text(Demo.business, style = MaterialTheme.typography.titleMedium)
                            Text("${Demo.city} · ${Demo.number}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            item { GroupTitle("Assistant") }
            item { Item(0, 3, Icons.Outlined.SupportAgent, "Maya", "Voice Ava · answers every call") }
            item { Item(1, 3, Icons.Outlined.Schedule, "Business hours", "Mon–Fri 7 AM – 6 PM") }
            item { Item(2, 3, Icons.Outlined.CalendarMonth, "Calendar", "Google · Brightwater Jobs") }
            item { GroupTitle("Call rules") }
            item { Item(0, 3, Icons.Outlined.FiberManualRecord, "Recording notice", "Said at the start of each call", true) }
            item { Item(1, 3, Icons.Outlined.Info, "AI disclosure", "Maya says she is an AI assistant", true) }
            item { Item(2, 3, Icons.Outlined.BeachAccess, "Vacation mode", "Off", false) }
            item { GroupTitle("You") }
            item { Item(0, 2, Icons.Outlined.Notifications, "Notifications", "Urgent calls ring at once") }
            item { Item(1, 2, Icons.Outlined.AccountCircle, Demo.owner, Demo.ownerEmail) }
        }
    }
}

@Composable
private fun GroupTitle(text: String) {
    Text(text, Modifier.padding(start = 32.dp, top = 24.dp, bottom = 8.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Item(i: Int, n: Int, icon: ImageVector, title: String, sub: String, switch: Boolean? = null) {
    GroupItem(i, n) {
        ListItem(
            colors = ListItemDefaults.colors(containerColor = card()),
            leadingContent = {
                Box(Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHigh), contentAlignment = Alignment.Center) { Icon(icon, null, Modifier.size(22.dp)) }
            },
            headlineContent = { Text(title, fontWeight = FontWeight.Medium) },
            supportingContent = { Text(sub) },
            trailingContent = switch?.let { { Switch(checked = it, onCheckedChange = {}) } },
        )
    }
}
