package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.api.ApiError
import ai.linedesk.app.model.Format
import ai.linedesk.app.store.AppState
import ai.linedesk.app.store.Store
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.Business
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SupportAgent
import androidx.compose.material.icons.outlined.SwapHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.LargeFlexibleTopAppBar
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** This phone's push switch (store/Push.kt with the permission prompt); a stub in tests. */
interface PushSwitch {
    /** Firebase is set up in this build. */
    val available: Boolean
    val on: Boolean
    /** The person turned notifications off for the app in the phone's settings. */
    val denied: Boolean
    /** Turns it on (asking the phone once) or off. */
    suspend fun set(on: Boolean)
}

/** A page of the web app to open inside the app. */
data class WebPage(val path: String, val title: String)

/**
 * The account, the workspace, this phone's notifications and sign-out, grouped as Android 16 Settings (version B).
 * Everything deeper (the assistant, numbers, team, billing) opens the web app inside the app, signed in.
 */
@Composable
fun SettingsScreen(state: AppState, store: Store, push: PushSwitch, onWeb: (WebPage) -> Unit, bottomBar: @Composable () -> Unit) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    val scope = rememberCoroutineScope()
    var confirmSignOut by remember { mutableStateOf(false) }
    var pushOn by remember { mutableStateOf(push.on) }
    var pushBusy by remember { mutableStateOf(false) }
    val platform = LocalPlatform.current
    val assistant = assistantName(state)

    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        containerColor = pageColor(),
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text(stringResource(R.string.tab_settings)) },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = pageColor(), scrolledContainerColor = pageColor()),
                scrollBehavior = scroll,
            )
        },
        bottomBar = bottomBar,
    ) { pad ->
        val assistantTitle = stringResource(R.string.settings_assistant, assistant)
        val numbers = stringResource(R.string.settings_phone_numbers)
        val team = stringResource(R.string.settings_team)
        val workspaceSettings = stringResource(R.string.settings_workspace_settings)
        val profile = stringResource(R.string.settings_profile)
        val security = stringResource(R.string.settings_security)
        val delete = stringResource(R.string.settings_delete_account)
        LazyColumn(Modifier.fillMaxSize().testTag("settings"), contentPadding = PaddingValues(top = pad.calculateTopPadding(), bottom = pad.calculateBottomPadding() + 24.dp)) {
            item { AccountCard(state) { onWeb(WebPage("/#account/profile", it)) } }

            item { GroupTitle(stringResource(R.string.settings_workspace)) }
            val workspaces = state.me?.workspaces.orEmpty().filter { !it.disabled }
            val rows = 4 + if (workspaces.size > 1) 1 else 0
            var i = 0
            if (workspaces.size > 1) {
                item { WorkspaceSwitch(i, rows, state, store) }
                i++
            }
            item { LinkItem(i, rows, Icons.Outlined.SupportAgent, assistantTitle) { onWeb(WebPage("/#assistant", assistantTitle)) } }
            item { LinkItem(i + 1, rows, Icons.Outlined.Phone, numbers) { onWeb(WebPage("/#workspace/phone", numbers)) } }
            item { LinkItem(i + 2, rows, Icons.Outlined.Group, team) { onWeb(WebPage("/#workspace/team", team)) } }
            item { LinkItem(i + 3, rows, Icons.Outlined.Settings, workspaceSettings) { onWeb(WebPage("/#workspace/general", workspaceSettings)) } }

            item { GroupTitle(stringResource(R.string.settings_this_phone)) }
            item {
                GroupItem(0, 1) {
                    ListItem(
                        colors = ListItemDefaults.colors(containerColor = cardColor()),
                        leadingContent = { RowIcon(Icons.Outlined.Notifications) },
                        headlineContent = { Text(stringResource(R.string.settings_notifications), fontWeight = FontWeight.Medium) },
                        supportingContent = {
                            Text(
                                stringResource(
                                    when {
                                        !push.available -> R.string.settings_notifications_unavailable
                                        push.denied -> R.string.settings_notifications_denied
                                        else -> R.string.settings_notifications_line
                                    },
                                ),
                            )
                        },
                        trailingContent = {
                            Switch(
                                checked = pushOn,
                                enabled = push.available && !pushBusy,
                                modifier = Modifier.testTag("notifications"),
                                onCheckedChange = { on ->
                                    pushBusy = true
                                    scope.launch {
                                        try {
                                            push.set(on)
                                        } catch (e: ApiError) {
                                            store.note(e)
                                        }
                                        pushOn = push.on
                                        pushBusy = false
                                    }
                                },
                            )
                        },
                    )
                }
            }

            item { GroupTitle(stringResource(R.string.settings_account)) }
            item { LinkItem(0, 3, Icons.Outlined.AccountCircle, profile) { onWeb(WebPage("/#account/profile", profile)) } }
            item { LinkItem(1, 3, Icons.Outlined.Lock, security) { onWeb(WebPage("/#account/security", security)) } }
            item {
                GroupItem(2, 3) {
                    ListItem(
                        modifier = Modifier.clickable { confirmSignOut = true }.testTag("signOut"),
                        colors = ListItemDefaults.colors(containerColor = cardColor()),
                        leadingContent = { RowIcon(Icons.AutoMirrored.Outlined.Logout) },
                        headlineContent = { Text(stringResource(R.string.settings_sign_out), fontWeight = FontWeight.Medium) },
                    )
                }
            }
            item { Spacer(Modifier.size(16.dp)) }
            item {
                GroupItem(0, 1) {
                    ListItem(
                        modifier = Modifier.clickable { onWeb(WebPage("/#workspace/team", delete)) },
                        colors = ListItemDefaults.colors(containerColor = cardColor()),
                        leadingContent = { Icon(Icons.Outlined.DeleteOutline, null, tint = LocalSignal.current.urgent) },
                        headlineContent = { Text(delete, color = LocalSignal.current.urgent, fontWeight = FontWeight.Medium) },
                        supportingContent = { Text(stringResource(R.string.settings_delete_account_line)) },
                    )
                }
            }
            item {
                Text(
                    stringResource(R.string.settings_version, platform.appVersion, store.api.base.host),
                    Modifier.fillMaxWidth().padding(24.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text(stringResource(R.string.settings_sign_out_question)) },
            confirmButton = {
                TextButton({
                    confirmSignOut = false
                    scope.launch { store.signOut() }
                }) { Text(stringResource(R.string.settings_sign_out), color = LocalSignal.current.urgent) }
            },
            dismissButton = { TextButton({ confirmSignOut = false }) { Text(stringResource(R.string.common_cancel)) } },
        )
    }
}

/** The workspace and who is signed in. */
@Composable
private fun AccountCard(state: AppState, onProfile: (String) -> Unit) {
    val profile = stringResource(R.string.settings_profile)
    Surface(
        onClick = { onProfile(profile) },
        modifier = Modifier.padding(horizontal = 16.dp).fillMaxWidth().testTag("profile"),
        shape = RoundedCornerShape(28.dp),
        color = cardColor(),
    ) {
        Row(Modifier.padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(56.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHighest), contentAlignment = Alignment.Center) {
                Text(Format.initials(state.workspaceName), style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(state.workspaceName, style = MaterialTheme.typography.titleMedium)
                Text(
                    listOfNotNull(state.user?.name?.takeIf { it.isNotBlank() }, state.user?.email).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun WorkspaceSwitch(i: Int, n: Int, state: AppState, store: Store) {
    var open by remember { mutableStateOf(false) }
    GroupItem(i, n) {
        Box {
            ListItem(
                modifier = Modifier.clickable { open = true },
                colors = ListItemDefaults.colors(containerColor = cardColor()),
                leadingContent = { RowIcon(Icons.Outlined.Business) },
                headlineContent = { Text(stringResource(R.string.settings_switch_workspace), fontWeight = FontWeight.Medium) },
                supportingContent = { Text(state.workspaceName) },
                trailingContent = { Icon(Icons.Outlined.SwapHoriz, null) },
            )
            DropdownMenu(open, { open = false }) {
                state.me?.workspaces.orEmpty().filter { !it.disabled }.forEach { ws ->
                    DropdownMenuItem(
                        text = { Text(ws.name) },
                        trailingIcon = if (ws.id == state.me?.workspace?.id) ({ Icon(Icons.Outlined.Check, null) }) else null,
                        onClick = {
                            open = false
                            store.switchWorkspace(ws.id)
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun LinkItem(i: Int, n: Int, icon: ImageVector, title: String, onClick: () -> Unit) {
    GroupItem(i, n) {
        ListItem(
            modifier = Modifier.clickable(onClick = onClick),
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            leadingContent = { RowIcon(icon) },
            headlineContent = { Text(title, fontWeight = FontWeight.Medium) },
            trailingContent = { Icon(Icons.AutoMirrored.Outlined.OpenInNew, null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
        )
    }
}
