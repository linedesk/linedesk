package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.store.AppState
import ai.linedesk.app.store.LivePhase
import ai.linedesk.app.store.LiveProblem
import ai.linedesk.app.store.LiveState
import ai.linedesk.app.store.Store
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.CallReceived
import androidx.compose.material.icons.outlined.CallEnd
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Headphones
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.MicOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/** Listen / Take over shows only for members who may act on calls (`call:write`) and with the SDK in the app. */
fun canJoinLive(state: AppState, store: Store) = state.canWrite && store.live.available

/** What a live call's state and problem say, in the reader's words. */
@Composable
fun liveStateText(live: LiveState, assistant: String): String? = when (live.phase) {
    LivePhase.Joining -> stringResource(R.string.live_joining)
    LivePhase.Listening -> stringResource(R.string.live_listening)
    LivePhase.HandingOff -> stringResource(R.string.live_handing_off, assistant)
    LivePhase.Talking -> stringResource(R.string.live_talking) + ". " + stringResource(R.string.live_not_recorded)
    LivePhase.Idle -> null
}

@Composable
fun liveProblemText(problem: LiveProblem): String = when (problem) {
    is LiveProblem.Words -> problem.text
    LiveProblem.NotSetUp -> stringResource(R.string.live_not_set_up)
    LiveProblem.Ended -> stringResource(R.string.live_ended)
    LiveProblem.JoinFailed -> stringResource(R.string.live_join_failed)
    LiveProblem.JoinFailedShort -> stringResource(R.string.live_join_failed_short)
    LiveProblem.Unreachable -> stringResource(R.string.live_unreachable)
    LiveProblem.Refused -> stringResource(R.string.live_refused)
    LiveProblem.HandOffTimeout -> stringResource(R.string.live_hand_off_timeout)
    LiveProblem.MicBlocked -> stringResource(R.string.live_mic_blocked)
}

private class LiveActions(val listen: () -> Unit, val takeOver: () -> Unit, val leave: () -> Unit, val mute: () -> Unit)

@Composable
private fun rememberLiveActions(store: Store, call: Call): LiveActions {
    val platform = LocalPlatform.current
    val scope = rememberCoroutineScope()
    val live = store.live
    return LiveActions(
        listen = { scope.launch { live.listen(call) } },
        takeOver = {
            scope.launch {
                live.takeOver(call) { suspendCancellableCoroutine { cont -> platform.askMicrophone { cont.resume(it) } } }
            }
        },
        leave = { live.leave() },
        mute = { live.toggleMute() },
    )
}

/** The call page: labelled buttons, the state in words, a problem in red. */
@Composable
fun LiveControls(store: Store, call: Call, assistant: String, modifier: Modifier = Modifier) {
    val live by store.live.state.collectAsState()
    val on = live.isOn(call.id)
    val act = rememberLiveActions(store, call)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when {
                !on -> {
                    FilledTonalButton(act.listen, Modifier.testTag("listen")) { Label(Icons.Outlined.Headphones, stringResource(R.string.live_listen)) }
                    Button(act.takeOver, Modifier.testTag("takeOver")) { Label(Icons.AutoMirrored.Outlined.CallReceived, stringResource(R.string.live_take_over)) }
                }
                live.phase == LivePhase.Talking -> {
                    FilledTonalButton(act.mute, Modifier.testTag("mute")) {
                        if (live.muted) Label(Icons.Outlined.MicOff, stringResource(R.string.live_unmute))
                        else Label(Icons.Outlined.Mic, stringResource(R.string.live_mute))
                    }
                    Button(
                        act.leave, Modifier.testTag("hangUp"),
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error, contentColor = MaterialTheme.colorScheme.onError),
                    ) { Label(Icons.Outlined.CallEnd, stringResource(R.string.live_hang_up)) }
                }
                live.phase == LivePhase.Listening -> {
                    Button(act.takeOver, Modifier.testTag("takeOver")) { Label(Icons.AutoMirrored.Outlined.CallReceived, stringResource(R.string.live_take_over)) }
                    OutlinedButton(act.leave, Modifier.testTag("stopListening")) { Label(Icons.Outlined.Close, stringResource(R.string.live_stop_listening)) }
                }
                else -> {
                    CircularProgressIndicator(Modifier.size(24.dp).align(Alignment.CenterVertically), strokeWidth = 2.dp)
                    OutlinedButton(act.leave, Modifier.testTag("cancelLive")) { Text(stringResource(R.string.common_cancel)) }
                }
            }
        }
        if (on) liveStateText(live, assistant)?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        val problem = live.problem
        if (problem != null && (live.callId == call.id || live.callId == null)) {
            Text(liveProblemText(problem), Modifier.testTag("liveProblem"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
        }
    }
}

/** The live-call bar and the inbox's live card: icons only, each with its words for TalkBack. */
@Composable
fun LiveIcons(store: Store, call: Call, assistant: String) {
    val live by store.live.state.collectAsState()
    val on = live.isOn(call.id)
    val act = rememberLiveActions(store, call)
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        when {
            !on -> {
                RoundIcon(Icons.Outlined.Headphones, stringResource(R.string.live_listen_title), "barListen", act.listen)
                RoundIcon(Icons.AutoMirrored.Outlined.CallReceived, stringResource(R.string.live_take_over_title, assistant), "barTakeOver", act.takeOver, strong = true)
            }
            live.phase == LivePhase.Talking -> {
                RoundIcon(if (live.muted) Icons.Outlined.MicOff else Icons.Outlined.Mic, stringResource(if (live.muted) R.string.live_unmute else R.string.live_mute), "barMute", act.mute)
                RoundIcon(Icons.Outlined.CallEnd, stringResource(R.string.live_hang_up_title), "barHangUp", act.leave, danger = true)
            }
            live.phase == LivePhase.Listening -> {
                RoundIcon(Icons.AutoMirrored.Outlined.CallReceived, stringResource(R.string.live_take_over_title, assistant), "barTakeOver", act.takeOver, strong = true)
                RoundIcon(Icons.Outlined.Close, stringResource(R.string.live_stop_listening), "barStop", act.leave)
            }
            else -> {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                RoundIcon(Icons.Outlined.Close, stringResource(R.string.common_cancel), "barCancel", act.leave)
            }
        }
    }
}

@Composable
private fun Label(icon: ImageVector, text: String) {
    Icon(icon, null, Modifier.size(18.dp))
    Text(text, Modifier.padding(start = 8.dp))
}

@Composable
private fun RoundIcon(icon: ImageVector, words: String, tag: String, onClick: () -> Unit, strong: Boolean = false, danger: Boolean = false) {
    val m = Modifier.size(40.dp).testTag(tag)
    when {
        danger -> FilledIconButton(
            onClick, m,
            colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.error, contentColor = MaterialTheme.colorScheme.onError),
        ) { Icon(icon, words, Modifier.size(20.dp)) }
        strong -> FilledIconButton(onClick, m) { Icon(icon, words, Modifier.size(20.dp)) }
        else -> FilledTonalIconButton(onClick, m) { Icon(icon, words, Modifier.size(20.dp)) }
    }
}
