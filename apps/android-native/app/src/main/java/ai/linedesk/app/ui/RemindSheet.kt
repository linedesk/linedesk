package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.Format
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.Reminders
import ai.linedesk.app.store.Store
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** "Remind me": the preset times (apps/web/src/inbox/remind.ts) in a bottom sheet. */
@Composable
fun RemindSheet(call: Call, store: Store, onClose: () -> Unit) {
    val options = remember { Reminders.options() }
    ModalBottomSheet(onDismissRequest = onClose) {
        Column(Modifier.navigationBarsPadding().padding(bottom = 16.dp)) {
            Text(stringResource(R.string.inbox_remind_title), Modifier.padding(horizontal = 24.dp), style = MaterialTheme.typography.titleLarge)
            Text(
                stringResource(R.string.inbox_remind_group),
                Modifier.padding(horizontal = 24.dp, vertical = 4.dp),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            options.forEach { option ->
                ListItem(
                    modifier = Modifier.clickable { store.remind(call, option.at); onClose() },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                    leadingContent = { Icon(Icons.Outlined.Schedule, null) },
                    headlineContent = { Text(reminderLabel(option.preset)) },
                    trailingContent = { Text(Format.weekdayTime(option.at), style = MaterialTheme.typography.labelLarge) },
                )
            }
            if (Inbox.hasReminder(call)) {
                ListItem(
                    modifier = Modifier.clickable { store.clearReminder(call); onClose() },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                    leadingContent = { Icon(Icons.Outlined.Close, null) },
                    headlineContent = { Text(stringResource(R.string.inbox_remind_clear)) },
                )
            }
        }
    }
}
