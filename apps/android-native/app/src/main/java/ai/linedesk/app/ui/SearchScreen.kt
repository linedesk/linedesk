package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.store.AppState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow

/** Every call that matches: caller, number, title, summary and transcript; the newest first. */
fun searchCalls(state: AppState, query: String, name: (Call) -> String): List<Call> {
    val all = state.calls.filter { it.deletedAt == null }.sortedByDescending { it.startedAt }
    val q = query.trim()
    if (q.isEmpty()) return all.take(20)
    val digits = q.filter(Char::isDigit)
    return all.filter { call ->
        name(call).contains(q, true) || (call.title ?: "").contains(q, true) || (call.summary ?: "").contains(q, true) ||
            (digits.length >= 3 && call.fromNumber.contains(digits)) ||
            state.segments[call.id].orEmpty().any { it.text.contains(q, true) }
    }
}

/** Search over every call. */
@Composable
fun SearchScreen(state: AppState, onOpenCall: (String) -> Unit, onBack: () -> Unit) {
    var query by remember { mutableStateOf("") }
    val names = state.contacts
    val results = remember(state.calls, names, query) {
        searchCalls(state, query) { Inbox.contactName(state.contact(it)) ?: it.fromNumber }
    }
    Scaffold(
        containerColor = pageColor(),
        topBar = { SearchBar(query, { query = it }, stringResource(R.string.inbox_search_placeholder), onBack) },
    ) { pad ->
        LazyColumn(Modifier.fillMaxSize().testTag("search"), contentPadding = pad) {
            item { GroupTitle(stringResource(if (query.isBlank()) R.string.search_recent else R.string.search_calls)) }
            itemsIndexed(results, key = { _, c -> c.id }) { i, call ->
                GroupItem(i, results.size) {
                    ListItem(
                        modifier = Modifier.clickable { onOpenCall(call.id) },
                        colors = ListItemDefaults.colors(containerColor = cardColor()),
                        headlineContent = { Text(callTitle(call), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        supportingContent = {
                            Text(stringResource(R.string.search_line, callerName(call, state.contact(call)), callTime(call.startedAt)), maxLines = 1)
                        },
                    )
                }
            }
            if (results.isEmpty()) item { EmptyNote(stringResource(R.string.search_no_match), Icons.Outlined.SearchOff) }
        }
    }
}
