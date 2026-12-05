package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Contact
import ai.linedesk.app.model.Format
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.store.AppState
import ai.linedesk.app.store.Store
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.People
import androidx.compose.material.icons.outlined.PersonSearch
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LargeFlexibleTopAppBar
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.Instant

/** Contacts that are shown: not deleted or merged, found by name, number or company; by name. */
fun shownContacts(state: AppState, query: String): List<Contact> {
    val digits = query.filter(Char::isDigit)
    return state.contacts.values
        .filter { it.deletedAt == null && it.mergedInto == null }
        .filter {
            query.isBlank() || it.displayName.contains(query, ignoreCase = true) ||
                (digits.isNotEmpty() && it.phone.contains(digits)) || (it.company ?: "").contains(query, ignoreCase = true)
        }
        .sortedBy { it.displayName.lowercase() }
}

/** Everyone who called, by name, searchable (version B: grouped rows, no pictures; design rule 2). */
@Composable
fun ContactsScreen(state: AppState, onOpen: (Contact) -> Unit, bottomBar: @Composable () -> Unit) {
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    var searching by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    val contacts = remember(state.contacts, query) { shownContacts(state, query) }
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        containerColor = pageColor(),
        topBar = {
            if (searching) {
                SearchBar(query, { query = it }, stringResource(R.string.contacts_search)) { searching = false; query = "" }
            } else {
                LargeFlexibleTopAppBar(
                    title = { Text(stringResource(R.string.tab_contacts)) },
                    subtitle = { Text(stringResource(R.string.contacts_count, contacts.size)) },
                    actions = { IconButton({ searching = true }) { Icon(Icons.Outlined.Search, stringResource(R.string.contacts_search)) } },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = pageColor(), scrolledContainerColor = pageColor()),
                    scrollBehavior = scroll,
                )
            }
        },
        bottomBar = bottomBar,
    ) { pad ->
        LazyColumn(Modifier.fillMaxSize().testTag("contacts"), contentPadding = pad) {
            itemsIndexed(contacts, key = { _, c -> c.id }) { i, contact ->
                GroupItem(i, contacts.size) { ContactRow(state, contact) { onOpen(contact) } }
            }
            if (contacts.isEmpty() && state.loaded) {
                item {
                    EmptyNote(
                        stringResource(if (query.isBlank()) R.string.contacts_empty else R.string.contacts_no_match),
                        if (query.isBlank()) Icons.Outlined.People else Icons.Outlined.PersonSearch,
                    )
                }
            }
        }
    }
}

@Composable
private fun ContactRow(state: AppState, contact: Contact, onClick: () -> Unit) {
    val last = state.calls.filter { it.contactId == contact.id && it.deletedAt == null }.maxByOrNull { it.startedAt }
    val next = state.bookings.filter { it.contactId == contact.id && it.status != "cancelled" && it.startAt.isAfter(Instant.now()) }.minByOrNull { it.startAt }
    ListItem(
        modifier = Modifier.clickable(onClick = onClick),
        colors = ListItemDefaults.colors(containerColor = cardColor()),
        headlineContent = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(contact.displayName, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (contact.blockedAt != null) {
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.contacts_blocked), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        supportingContent = {
            val line = when {
                last != null -> stringResource(R.string.contacts_last_call, callTitle(last), listTime(last.startedAt))
                !contact.company.isNullOrBlank() -> contact.company
                else -> Format.phone(contact.phone)
            }
            Text(line, maxLines = 1, overflow = TextOverflow.Ellipsis)
        },
        trailingContent = next?.let {
            {
                Column(horizontalAlignment = Alignment.End) {
                    Text(Format.weekdayTime(it.startAt), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                    Text(stringResource(R.string.contacts_booked), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
    )
}

/** A search field in place of the app bar. */
@Composable
fun SearchBar(query: String, onQuery: (String) -> Unit, placeholder: String, onClose: () -> Unit) {
    TopAppBar(
        navigationIcon = { IconButton(onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.common_back)) } },
        title = {
            TextField(
                query,
                onQuery,
                Modifier.fillMaxWidth().testTag("searchField"),
                placeholder = { Text(placeholder, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                singleLine = true,
                colors = TextFieldDefaults.colors(
                    focusedContainerColor = Color.Transparent,
                    unfocusedContainerColor = Color.Transparent,
                    focusedIndicatorColor = Color.Transparent,
                    unfocusedIndicatorColor = Color.Transparent,
                ),
            )
        },
        actions = {
            if (query.isNotEmpty()) IconButton({ onQuery("") }) { Icon(Icons.Outlined.Close, stringResource(R.string.common_close)) }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = pageColor()),
    )
}

/** One contact: how to reach them, what they told the assistant, and their calls. */
@Composable
fun ContactPage(state: AppState, store: Store, contactId: String, onOpenCall: (String) -> Unit, onBack: () -> Unit) {
    val contact = state.contacts[contactId]
    val platform = LocalPlatform.current
    var editing by remember { mutableStateOf(false) }
    Scaffold(
        containerColor = pageColor(),
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = { IconButton(onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.common_back)) } },
                actions = {
                    if (contact != null && state.canEditContacts) {
                        IconButton({ editing = true }, Modifier.testTag("editContact")) { Icon(Icons.Outlined.Edit, stringResource(R.string.contacts_edit)) }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = pageColor()),
            )
        },
    ) { pad ->
        if (contact == null) {
            EmptyNote(stringResource(R.string.contacts_not_found), Icons.Outlined.PersonSearch, Modifier.padding(pad))
            return@Scaffold
        }
        val calls = state.calls.filter { it.contactId == contactId && it.deletedAt == null }.sortedByDescending { it.startedAt }
        LazyColumn(
            Modifier.fillMaxSize().testTag("contactPage"),
            contentPadding = PaddingValues(top = pad.calculateTopPadding(), bottom = pad.calculateBottomPadding() + 16.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            item {
                Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 16.dp)) {
                    Text(contact.displayName, style = MaterialTheme.typography.headlineMedium)
                    contact.company?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (contact.blockedAt == null && contact.phone.startsWith("+")) {
                        Spacer(Modifier.height(12.dp))
                        Button({ platform.dial(contact.phone) }, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) {
                            Icon(Icons.Outlined.Call, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.contacts_call))
                        }
                    }
                }
            }
            val facts = buildList {
                add(R.string.contacts_phone to Format.phone(contact.phone))
                contact.email?.takeIf { it.isNotBlank() }?.let { add(R.string.contacts_email to it) }
                contact.address?.takeIf { it.isNotBlank() }?.let { add(R.string.contacts_address to it) }
                contact.note?.takeIf { it.isNotBlank() }?.let { add(R.string.contacts_note to it) }
            }
            itemsIndexed(facts) { i, (label, value) ->
                GroupItem(i, facts.size) {
                    ListItem(
                        colors = ListItemDefaults.colors(containerColor = cardColor()),
                        overlineContent = { Text(stringResource(label)) },
                        headlineContent = { Text(value) },
                    )
                }
            }
            if (calls.isNotEmpty()) {
                item { GroupTitle(stringResource(R.string.contacts_calls)) }
                itemsIndexed(calls, key = { _, c -> c.id }) { i, call ->
                    GroupItem(i, calls.size) {
                        ListItem(
                            modifier = Modifier.clickable { onOpenCall(call.id) },
                            colors = ListItemDefaults.colors(containerColor = cardColor()),
                            headlineContent = { Text(callTitle(call), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            supportingContent = { Text(callTime(call.startedAt)) },
                            trailingContent = { CallTags(call, Inbox.status(call, state.segments[call.id].orEmpty())) },
                        )
                    }
                }
            }
        }
    }
    if (editing && contact != null) ContactEditor(contact, store) { editing = false }
}

/** Edit contact: name, company, email, address, note (`contact.update`); the number stays. */
@Composable
fun ContactEditor(contact: Contact, store: Store, onClose: () -> Unit) {
    var name by remember { mutableStateOf(contact.name ?: "") }
    var company by remember { mutableStateOf(contact.company ?: "") }
    var email by remember { mutableStateOf(contact.email ?: "") }
    var address by remember { mutableStateOf(contact.address ?: "") }
    var note by remember { mutableStateOf(contact.note ?: "") }
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.navigationBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.contacts_edit_title), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                TextButton(onClose) { Text(stringResource(R.string.common_cancel)) }
                Button({
                    store.updateContact(contact, name, company, email, address, note)
                    onClose()
                }, Modifier.testTag("saveContact")) { Text(stringResource(R.string.common_save)) }
            }
            OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth().testTag("contactName"), label = { Text(stringResource(R.string.contacts_name)) }, singleLine = true)
            OutlinedTextField(company, { company = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.contacts_company)) }, singleLine = true)
            OutlinedTextField(
                email, { email = it }, Modifier.fillMaxWidth(),
                label = { Text(stringResource(R.string.contacts_email)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            )
            OutlinedTextField(address, { address = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.contacts_address)) })
            OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.contacts_note)) }, minLines = 3)
            Text(
                stringResource(R.string.contacts_phone_fixed, Format.phone(contact.phone)),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
