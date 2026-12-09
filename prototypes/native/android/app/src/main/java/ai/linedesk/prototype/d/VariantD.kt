package ai.linedesk.prototype.d

import ai.linedesk.prototype.demo.Call
import ai.linedesk.prototype.demo.Demo
import ai.linedesk.prototype.demo.View
import ai.linedesk.prototype.ui.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * D: "Expressive". Material 3 Expressive: MaterialExpressiveTheme with the expressive motion scheme, a large
 * flexible app bar that says what needs you in big type, one hero card for the most urgent call with a
 * connected button group, shape-morphing avatars, a contained loading indicator for the live call, a floating
 * toolbar with a FAB on the call page, the short navigation bar.
 */
object VariantD : Variant {
    override val key = "D"
    override val title = "Expressive"

    private val base = Typography()
    private val type = base.copy(
        displaySmall = base.displaySmall.copy(fontWeight = FontWeight.Medium, letterSpacing = (-0.5).sp),
        headlineLarge = base.headlineLarge.copy(fontWeight = FontWeight.Medium),
        headlineMedium = base.headlineMedium.copy(fontWeight = FontWeight.Medium, letterSpacing = (-0.25).sp),
        titleLarge = base.titleLarge.copy(fontWeight = FontWeight.Medium),
    )

    @Composable
    override fun Theme(dark: Boolean, content: @Composable () -> Unit) =
        BrandTheme(dark, typography = type, shapes = Shapes(medium = RoundedCornerShape(20.dp), large = RoundedCornerShape(32.dp), extraLarge = RoundedCornerShape(40.dp)), expressive = true, content = content)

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
    ShortNavigationBar(windowInsets = bottomInsets(), containerColor = MaterialTheme.colorScheme.surfaceContainer) {
        ShortNavigationBarItem(selected == Screen.Inbox, { nav.onTab(Screen.Inbox) }, icon = { BadgedBox(badge = { Badge(containerColor = LocalSignal.current.live, contentColor = LocalSignal.current.onLive) { Text("3") } }) { Icon(if (selected == Screen.Inbox) Icons.Filled.Inbox else Icons.Outlined.Inbox, null) } }, label = { Text("Inbox") })
        ShortNavigationBarItem(false, {}, icon = { Icon(Icons.Outlined.CalendarMonth, null) }, label = { Text("Calendar") })
        ShortNavigationBarItem(selected == Screen.Contacts, { nav.onTab(Screen.Contacts) }, icon = { Icon(Icons.Outlined.Contacts, null) }, label = { Text("Contacts") })
        ShortNavigationBarItem(selected == Screen.Settings, { nav.onTab(Screen.Settings) }, icon = { Icon(Icons.Outlined.Settings, null) }, label = { Text("Settings") })
    }
}

@Composable
private fun BigBar(title: String, subtitle: String, scroll: TopAppBarScrollBehavior, nav: Nav? = null, actions: @Composable RowScope.() -> Unit = {}) {
    LargeFlexibleTopAppBar(
        title = { Text(title, style = MaterialTheme.typography.displaySmall) },
        subtitle = { Text(subtitle, style = MaterialTheme.typography.titleMedium) },
        navigationIcon = { if (nav != null) FilledTonalIconButton(nav.onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
        actions = actions,
        expandedHeight = 168.dp,
        windowInsets = topInsets(),
        scrollBehavior = scroll,
    )
}

/** The views as a connected button group (expressive): the chosen one is a full pill. */
@Composable
private fun ViewGroup() {
    val labels = listOf("Needs you", "Handled", "Spam")
    Row(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
        labels.forEachIndexed { i, label ->
            ToggleButton(
                checked = i == 0,
                onCheckedChange = {},
                modifier = Modifier.weight(1f),
                shapes = when (i) {
                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                    labels.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                },
            ) { Text(label) }
        }
    }
}

@Composable
private fun Inbox(nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = {
            BigBar("3 need you", "Maya handled 12 calls today", scroll) {
                IconButton({}) { Icon(Icons.Outlined.Search, "Search") }
                ShapeInitials(Demo.owner, 0, Modifier.padding(end = 12.dp), size = 36.dp)
            }
        },
        bottomBar = { NavBar(Screen.Inbox, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { ViewGroup() }
            item { Hero(Demo.sarah) { nav.onOpenCall(Demo.sarah) } }
            item { Live(Demo.live) }
            val rest = Demo.calls(View.NeedsYou).filter { !it.live && !it.urgent }
            itemsIndexed(rest) { i, call -> Small(call, i + 1) }
        }
    }
}

@Composable
private fun Hero(call: Call, onClick: () -> Unit) {
    val s = LocalSignal.current
    Card(onClick = onClick, modifier = Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.extraLarge, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh)) {
        Column(Modifier.padding(24.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("URGENT", color = s.urgent, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                Spacer(Modifier.weight(1f))
                UnreadDot()
                Spacer(Modifier.width(6.dp))
                Text("${call.time} · ${call.duration}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(call.issue, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.headlineLarge)
            Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                ShapeInitials(call.caller, 0, size = 32.dp, container = MaterialTheme.colorScheme.surfaceContainerLowest)
                Spacer(Modifier.width(10.dp))
                Text("${call.caller} · ${call.address}", style = MaterialTheme.typography.titleSmall)
            }
            Text(call.summary, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodyLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = 20.dp).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                Button({}, Modifier.weight(1.6f).height(56.dp), shape = ButtonGroupDefaults.connectedLeadingButtonShapes().shape) {
                    Icon(Icons.Outlined.Call, null); Spacer(Modifier.width(8.dp)); Text("Call back", style = MaterialTheme.typography.titleMedium)
                }
                FilledTonalButton({}, Modifier.weight(1f).height(56.dp), shape = ButtonGroupDefaults.connectedMiddleButtonShapes().shape, colors = ButtonDefaults.filledTonalButtonColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest)) { Text("Done") }
                FilledTonalIconButton({}, Modifier.size(56.dp), shape = ButtonGroupDefaults.connectedTrailingButtonShapes().shape, colors = IconButtonDefaults.filledTonalIconButtonColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest)) { Icon(Icons.Outlined.Schedule, "Remind") }
            }
        }
    }
}

@Composable
private fun Live(call: Call) {
    val s = LocalSignal.current
    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.large, color = s.liveContainer) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            if (LocalStill.current) ContainedLoadingIndicator(progress = { 0.62f }, modifier = Modifier.size(48.dp), containerColor = s.live, indicatorColor = s.onLive)
            else ContainedLoadingIndicator(Modifier.size(48.dp), containerColor = s.live, indicatorColor = s.onLive)
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text("Maya is on a call", style = MaterialTheme.typography.titleMedium)
                Text("${call.caller} · ${call.summary}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            TextButton({}) { Text("Listen") }
        }
    }
}

@Composable
private fun Small(call: Call, index: Int) {
    Box(Modifier.padding(horizontal = 16.dp)) { SwipeRow(peek = 0.dp, shape = MaterialTheme.shapes.large) {
        Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainerLow) {
            Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                ShapeInitials(call.caller, index, size = 52.dp)
                Spacer(Modifier.width(16.dp))
                Column(Modifier.weight(1f)) {
                    Text(call.issue, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(call.caller + if (call.calls > 1) " · ${call.calls} calls" else "", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(call.nextStep, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(call.time, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(8.dp))
                    if (call.unread) UnreadDot()
                }
            }
        }
    } }
}

@Composable
private fun CallPage(call: Call, nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = { BigBar(call.issue, "${call.caller} · ${call.time}", scroll, nav) { IconButton({}) { Icon(Icons.Outlined.MoreVert, "More") } } },
        contentWindowInsets = appInsets(),
    ) { pad ->
        Box(Modifier.fillMaxSize()) {
            LazyColumn(contentPadding = PaddingValues(top = pad.calculateTopPadding(), bottom = 140.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                item {
                    Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        UrgentLabel(filled = true)
                        Spacer(Modifier.width(8.dp))
                        Text("${call.duration} · Answered by Maya · ${call.number}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                item {
                    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                        Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            FilledIconButton({}, Modifier.size(56.dp), shape = androidx.compose.material3.MaterialShapes.Cookie9Sided.toShape()) { Icon(Icons.Filled.PlayArrow, "Play", Modifier.size(28.dp)) }
                            Spacer(Modifier.width(12.dp))
                            LinearWavyProgressIndicator(progress = { 0.31f }, modifier = Modifier.weight(1f), waveSpeed = if (LocalStill.current) 0.dp else WavyProgressIndicatorDefaults.LinearDeterminateWavelength)
                            Spacer(Modifier.width(12.dp))
                            Text("0:52", style = MaterialTheme.typography.labelLarge)
                            Spacer(Modifier.width(16.dp))
                        }
                    }
                }
                item {
                    Column(Modifier.padding(horizontal = 24.dp)) {
                        Text("Next step", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(call.nextStep, style = MaterialTheme.typography.headlineMedium)
                        Text(call.summary, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodyLarge)
                    }
                }
                item {
                    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainerLow) {
                        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("Transcript", style = MaterialTheme.typography.titleMedium)
                            Demo.transcript.take(4).forEach { line ->
                                Row {
                                    if (line.assistant) ShapeInitials("Maya", 2, size = 28.dp) else ShapeInitials(call.caller, 0, size = 28.dp, container = MaterialTheme.colorScheme.primary)
                                    Spacer(Modifier.width(12.dp))
                                    Text(line.text, style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        }
                    }
                }
            }
            HorizontalFloatingToolbar(
                expanded = true,
                floatingActionButton = {
                    FloatingToolbarDefaults.VibrantFloatingActionButton(onClick = {}) { Icon(Icons.Outlined.Call, "Call back") }
                },
                modifier = Modifier.align(Alignment.BottomCenter).windowInsetsPadding(bottomInsets()).padding(bottom = 16.dp),
                colors = FloatingToolbarDefaults.standardFloatingToolbarColors(),
            ) {
                IconButton({}) { Icon(Icons.Outlined.Done, "Done") }
                IconButton({}) { Icon(Icons.Outlined.Schedule, "Remind") }
                IconButton({}) { Icon(Icons.Outlined.PersonAddAlt, "Assign") }
                IconButton({}) { Icon(Icons.Outlined.Block, "Spam") }
            }
        }
    }
}

@Composable
private fun Contacts(nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = { BigBar("Contacts", "${Demo.contacts.size} people and companies", scroll) { IconButton({}) { Icon(Icons.Outlined.Search, "Search") } } },
        bottomBar = { NavBar(Screen.Contacts, nav) },
        floatingActionButton = { MediumFloatingActionButton({}) { Icon(Icons.Outlined.PersonAdd, "New contact", Modifier.size(28.dp)) } },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad) {
            item { Text("Called today", Modifier.padding(start = 24.dp, bottom = 12.dp), style = MaterialTheme.typography.titleMedium) }
            item {
                LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    itemsIndexed(Demo.contacts.filter { it.lastCall == "Today" }) { i, c ->
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(84.dp)) {
                            ShapeInitials(c.name, i, size = 72.dp)
                            Text(c.name.substringBefore(" "), Modifier.padding(top = 6.dp), style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }
            item { Text("Everyone", Modifier.padding(start = 24.dp, top = 24.dp, bottom = 8.dp), style = MaterialTheme.typography.titleMedium) }
            itemsIndexed(Demo.contacts) { i, c ->
                ListItem(
                    leadingContent = { ShapeInitials(c.name, i, size = 44.dp) },
                    headlineContent = { Text(c.name, style = MaterialTheme.typography.titleMedium) },
                    supportingContent = { Text("${c.kind} · ${c.detail}", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
            }
        }
    }
}

@Composable
private fun Settings(nav: Nav) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = { BigBar("Settings", Demo.business, scroll) },
        bottomBar = { NavBar(Screen.Settings, nav) },
        contentWindowInsets = appInsets(),
    ) { pad ->
        LazyColumn(contentPadding = pad, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            item {
                Surface(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.extraLarge, color = MaterialTheme.colorScheme.primary) {
                    Row(Modifier.padding(24.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Maya is answering", style = MaterialTheme.typography.headlineSmall)
                            Text("Every call, day and night · ${Demo.number}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.75f))
                        }
                        Switch(checked = true, onCheckedChange = {}, colors = SwitchDefaults.colors(checkedTrackColor = LocalSignal.current.live, checkedThumbColor = LocalSignal.current.onLive))
                    }
                }
            }
            val rows = listOf(
                Triple(Icons.Outlined.SupportAgent, "Assistant", "Voice Ava · greeting · questions"),
                Triple(Icons.Outlined.Schedule, "Business hours", "Mon–Fri 7 AM – 6 PM"),
                Triple(Icons.Outlined.CalendarMonth, "Calendar", "Google · Brightwater Jobs"),
                Triple(Icons.Outlined.Gavel, "Call rules", "Recording notice · AI disclosure"),
                Triple(Icons.Outlined.Notifications, "Notifications", "Urgent calls ring at once"),
                Triple(Icons.Outlined.Groups, "Team", "${Demo.owner} (owner)"),
            )
            itemsIndexed(rows) { i, (icon, title, sub) -> Row(i, rows.size, icon, title, sub) }
        }
    }
}

@Composable
private fun Row(i: Int, n: Int, icon: ImageVector, title: String, sub: String) {
    val big = 28.dp
    val small = 6.dp
    val shape = RoundedCornerShape(topStart = if (i == 0) big else small, topEnd = if (i == 0) big else small, bottomStart = if (i == n - 1) big else small, bottomEnd = if (i == n - 1) big else small)
    Surface(Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = shape, color = MaterialTheme.colorScheme.surfaceContainer) {
        androidx.compose.foundation.layout.Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clip(androidx.compose.material3.MaterialShapes.Cookie9Sided.toShape()).background(MaterialTheme.colorScheme.surfaceContainerHighest), contentAlignment = Alignment.Center) { Icon(icon, null) }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Text(sub, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Icon(Icons.Outlined.ChevronRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
