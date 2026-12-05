package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.InboxView
import ai.linedesk.app.store.AppState
import ai.linedesk.app.store.Phase
import ai.linedesk.app.store.Store
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.outlined.Business
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.People
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch

enum class Tab { Inbox, Contacts, Settings }

/** An open call: its id and the list it steps through (null: no stepping). */
data class OpenCall(val id: String, val order: List<String>?)

/** Where the app is: the tab, the inbox's view and what is open. Kept above the screens so a test can set it. */
class Nav(
    tab: Tab = Tab.Inbox,
    view: InboxView = InboxView.All,
    call: OpenCall? = null,
    contact: String? = null,
    search: Boolean = false,
) {
    var tab by mutableStateOf(tab)
    var view by mutableStateOf(view)
    var call by mutableStateOf(call)
    var contact by mutableStateOf(contact)
    var contactCall by mutableStateOf<String?>(null)
    var search by mutableStateOf(search)
    var searchCall by mutableStateOf<String?>(null)
    var web by mutableStateOf<WebPage?>(null)
}

/** Sign-in, or the app. */
@Composable
fun LinedeskRoot(store: Store, push: PushSwitch, onUseServer: (String) -> Unit, nav: Nav = remember { Nav() }) {
    val state by store.state.collectAsStateWithLifecycle()
    LinedeskTheme {
        when (state.phase) {
            Phase.Starting -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            Phase.SignedOut -> SignInScreen(store, state.notice, onUseServer)
            Phase.NoWorkspace -> NoWorkspace(store, nav)
            Phase.Ready -> MainScreens(state, store, push, nav)
        }
    }
}

@Composable
private fun NoWorkspace(store: Store, nav: Nav) {
    val scope = rememberCoroutineScope()
    nav.web?.let { page -> return WebScreen(store, page.path, page.title) { nav.web = null } }
    Surface(Modifier.fillMaxSize(), color = pageColor()) {
        Column(Modifier.safeDrawingPadding().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.height(96.dp))
            Icon(Icons.Outlined.Business, null)
            Text(stringResource(R.string.no_workspace_title), Modifier.padding(top = 12.dp), style = MaterialTheme.typography.headlineSmall)
            Text(stringResource(R.string.no_workspace_line), Modifier.padding(vertical = 12.dp), textAlign = TextAlign.Center)
            val title = stringResource(R.string.no_workspace_open_web)
            Button({ nav.web = WebPage("/", title) }) { Text(title) }
            TextButton({ scope.launch { store.signOut() } }) { Text(stringResource(R.string.settings_sign_out)) }
        }
    }
}

@Composable
private fun MainScreens(state: AppState, store: Store, push: PushSwitch, nav: Nav) {
    val snackbar = remember { SnackbarHostState() }
    val notice = state.notice
    val words = notice?.let { errorWords(it) }
    LaunchedEffect(notice) {
        if (words != null) {
            snackbar.showSnackbar(words)
            store.clearNotice()
        }
    }
    // A tapped notification or link opens its call.
    LaunchedEffect(state.openCallId) {
        state.openCallId?.let {
            nav.tab = Tab.Inbox
            nav.search = false
            nav.call = OpenCall(it, null)
            store.openCall(null)
        }
    }
    nav.web?.let { page -> return WebScreen(store, page.path, page.title) { nav.web = null } }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 600.dp
        if (wide) {
            Row(Modifier.fillMaxSize()) {
                Rail(state, nav)
                Box(Modifier.weight(1f)) { TabContent(state, store, push, nav, wide = true) }
            }
        } else {
            TabContent(state, store, push, nav, wide = false)
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = 96.dp))
    }
}

@Composable
private fun TabContent(state: AppState, store: Store, push: PushSwitch, nav: Nav, wide: Boolean) {
    val bottom: @Composable () -> Unit = { if (!wide) BottomBar(state, store, nav) }
    when (nav.tab) {
        Tab.Inbox -> InboxTab(state, store, nav, wide, bottom)
        Tab.Contacts -> ContactsTab(state, store, nav, wide, bottom)
        Tab.Settings -> SettingsScreen(state, store, push, { nav.web = it }, bottomBar = { if (!wide) BottomBar(state, store, nav) else LiveBarOnly(state, store, nav) })
    }
}

@Composable
private fun InboxTab(state: AppState, store: Store, nav: Nav, wide: Boolean, bottom: @Composable () -> Unit) {
    val open = nav.call
    if (nav.search) {
        BackHandler { if (nav.searchCall != null) nav.searchCall = null else nav.search = false }
        val id = nav.searchCall
        if (id != null) return CallPage(state, store, id, null, {}, onBack = { nav.searchCall = null })
        return SearchScreen(state, { nav.searchCall = it }) { nav.search = false }
    }
    val list: @Composable () -> Unit = {
        InboxScreen(
            state, store, nav.view,
            onView = { nav.view = it; if (wide) nav.call = null },
            selected = open?.id,
            onOpen = { call, order -> nav.call = OpenCall(call.id, order) },
            onSearch = { nav.search = true },
            onAccount = { nav.tab = Tab.Settings },
            bottomBar = bottom,
        )
    }
    if (open != null) BackHandler { nav.call = null }
    if (wide) {
        TwoPane(list) {
            if (open != null) {
                CallPage(state, store, open.id, open.order, onStep = { nav.call = open.copy(id = it) }, onBack = null)
            } else {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    EmptyNote(stringResource(R.string.inbox_no_call_open), Icons.Outlined.Inbox)
                }
            }
        }
    } else if (open != null) {
        CallPage(state, store, open.id, open.order, onStep = { nav.call = open.copy(id = it) }, onBack = { nav.call = null })
    } else {
        list()
    }
}

@Composable
private fun ContactsTab(state: AppState, store: Store, nav: Nav, wide: Boolean, bottom: @Composable () -> Unit) {
    val contact = nav.contact
    val call = nav.contactCall
    if (call != null) {
        BackHandler { nav.contactCall = null }
        return CallPage(state, store, call, null, {}, onBack = { nav.contactCall = null })
    }
    if (contact != null) BackHandler { nav.contact = null }
    val list: @Composable () -> Unit = { ContactsScreen(state, { nav.contact = it.id }, bottom) }
    if (wide) {
        TwoPane(list) {
            if (contact != null) {
                ContactPage(state, store, contact, { nav.contactCall = it }) { nav.contact = null }
            } else {
                Box(Modifier.fillMaxSize().padding(top = 96.dp)) { EmptyNote(stringResource(R.string.contacts_search), Icons.Outlined.People) }
            }
        }
    } else if (contact != null) {
        ContactPage(state, store, contact, { nav.contactCall = it }) { nav.contact = null }
    } else {
        list()
    }
}

/** The list on the left, what is open on the right (tablets, foldables, landscape). */
@Composable
private fun TwoPane(list: @Composable () -> Unit, detail: @Composable () -> Unit) {
    Row(Modifier.fillMaxSize()) {
        Box(Modifier.width(400.dp).fillMaxHeight()) { list() }
        VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Box(Modifier.weight(1f).fillMaxHeight()) { detail() }
    }
}

private data class TabItem(val tab: Tab, val label: Int, val on: ImageVector, val off: ImageVector)

private val tabs = listOf(
    TabItem(Tab.Inbox, R.string.tab_inbox, Icons.Filled.Inbox, Icons.Outlined.Inbox),
    TabItem(Tab.Contacts, R.string.tab_contacts, Icons.Filled.People, Icons.Outlined.People),
    TabItem(Tab.Settings, R.string.tab_settings, Icons.Filled.Settings, Icons.Outlined.Settings),
)

@Composable
private fun TabIcon(state: AppState, item: TabItem, selected: Boolean) {
    val unread = if (item.tab == Tab.Inbox) Inbox.unreadNeedsYou(state.calls) else 0
    BadgedBox(badge = { if (unread > 0) Badge(containerColor = LocalSignal.current.live, contentColor = LocalSignal.current.onLive) { Text(unread.toString()) } }) {
        Icon(if (selected) item.on else item.off, null)
    }
}

@Composable
private fun BottomBar(state: AppState, store: Store, nav: Nav) {
    Column {
        if (nav.tab != Tab.Inbox) LiveBarOnly(state, store, nav)
        NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
            tabs.forEach { item ->
                NavigationBarItem(
                    selected = nav.tab == item.tab,
                    onClick = { nav.tab = item.tab },
                    icon = { TabIcon(state, item, nav.tab == item.tab) },
                    label = { Text(stringResource(item.label)) },
                    modifier = Modifier.testTag("tab-${item.tab.name}"),
                )
            }
        }
    }
}

@Composable
private fun Rail(state: AppState, nav: Nav) {
    NavigationRail(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
        Spacer(Modifier.height(12.dp))
        tabs.forEach { item ->
            NavigationRailItem(
                selected = nav.tab == item.tab,
                onClick = { nav.tab = item.tab },
                icon = { TabIcon(state, item, nav.tab == item.tab) },
                label = { Text(stringResource(item.label)) },
            )
        }
    }
}

/** "Maya is on a call" above the tabs: the newest call in progress; a tap opens it. */
@Composable
private fun LiveBarOnly(state: AppState, store: Store, nav: Nav) {
    val live = Inbox.live(state.calls).firstOrNull() ?: return
    val s = LocalSignal.current
    Surface(
        onClick = {
            nav.tab = Tab.Inbox
            nav.call = OpenCall(live.id, null)
        },
        modifier = Modifier.fillMaxWidth().testTag("liveCallBar"),
        color = s.liveContainer,
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            LiveTag()
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.live_on_a_call, assistantName(state, live)), style = MaterialTheme.typography.titleSmall)
                LiveLine(state, live)
            }
            if (canJoinLive(state, store)) LiveIcons(store, live, assistantName(state, live))
            else Icon(Icons.Outlined.ChevronRight, null)
        }
    }
}
