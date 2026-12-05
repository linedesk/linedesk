package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.CallStatus
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.automirrored.outlined.PhoneMissed
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.sin

/** Cards lift off a tonal page as white surfaces with a soft shadow, as in the web app. */
@Composable
fun pageColor() = MaterialTheme.colorScheme.surfaceContainer

@Composable
fun cardColor() = MaterialTheme.colorScheme.surfaceContainerLowest

@Composable
fun UnreadDot(modifier: Modifier = Modifier, size: Dp = 8.dp) {
    val words = stringResource(R.string.inbox_row_unread)
    Box(modifier.size(size).clip(CircleShape).background(LocalSignal.current.live).semantics { contentDescription = words })
}

@Composable
fun UrgentTag(modifier: Modifier = Modifier) {
    val s = LocalSignal.current
    Text(
        stringResource(R.string.inbox_status_urgent),
        modifier.clip(RoundedCornerShape(6.dp)).background(s.urgentContainer).padding(horizontal = 6.dp, vertical = 2.dp),
        color = s.onUrgentContainer,
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.SemiBold,
    )
}

@Composable
fun MissedTag(modifier: Modifier = Modifier) {
    val s = LocalSignal.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Icon(Icons.AutoMirrored.Outlined.PhoneMissed, null, Modifier.size(14.dp), tint = s.urgent)
        Text(stringResource(R.string.inbox_status_missed), color = s.urgent, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun LiveTag(modifier: Modifier = Modifier) {
    val s = LocalSignal.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(s.live))
        Text(stringResource(R.string.inbox_status_live), color = s.live, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
    }
}

/** The tags of a call: live, urgent, missed. */
@Composable
fun CallTags(call: Call, status: CallStatus) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        if (call.isLive) LiveTag()
        if (call.isUrgent) UrgentTag()
        if (status == CallStatus.Missed) MissedTag()
    }
}

/** A fixed, deterministic waveform of the recording (decorative): the played part in ink, the rest grey. */
@Composable
fun Waveform(progress: Float, modifier: Modifier = Modifier, bars: Int = 48) {
    val played = MaterialTheme.colorScheme.onSurface
    val rest = MaterialTheme.colorScheme.outlineVariant
    Canvas(modifier) {
        val gap = 2.dp.toPx()
        val w = (size.width - gap * (bars - 1)) / bars
        for (i in 0 until bars) {
            val h = (0.22f + 0.78f * abs(sin(i * 0.61f) * sin(i * 0.23f + 1.3f))) * size.height
            drawRoundRect(
                color = if (i.toFloat() / bars < progress) played else rest,
                topLeft = Offset(i * (w + gap), (size.height - h) / 2f),
                size = Size(w, h),
                cornerRadius = CornerRadius(w / 2f),
            )
        }
    }
}

/** A card of the call page: white on the tonal page. */
@Composable
fun Block(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = MaterialTheme.shapes.large, color = cardColor(), shadowElevation = 1.dp) {
        Column(Modifier.padding(16.dp), content = content)
    }
}

/** Android 16 Settings grouping: items of one group share a container, only the group's ends are fully round. */
fun groupShape(i: Int, n: Int): RoundedCornerShape {
    val big = 24.dp
    val small = 4.dp
    return RoundedCornerShape(
        topStart = if (i == 0) big else small, topEnd = if (i == 0) big else small,
        bottomStart = if (i == n - 1) big else small, bottomEnd = if (i == n - 1) big else small,
    )
}

@Composable
fun GroupItem(i: Int, n: Int, content: @Composable () -> Unit) {
    Surface(Modifier.padding(horizontal = 16.dp, vertical = 1.dp).fillMaxWidth(), shape = groupShape(i, n), color = cardColor()) { content() }
}

@Composable
fun GroupTitle(text: String) {
    Text(text, Modifier.padding(start = 32.dp, top = 24.dp, bottom = 8.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** An icon in a grey circle, the leading part of a settings row. */
@Composable
fun RowIcon(icon: ImageVector) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHigh), contentAlignment = Alignment.Center) {
        Icon(icon, null, Modifier.size(22.dp))
    }
}

/** An empty list's words, centred. */
@Composable
fun EmptyNote(title: String, icon: ImageVector, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(icon, null, Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.size(12.dp))
        Text(title, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    }
}

/**
 * A card that swipes: towards the start for Done, towards the end for Remind. The card springs back; the inbox moves
 * it to its new view itself.
 */
@Composable
fun SwipeCard(shape: Shape, onDone: (() -> Unit)?, onRemind: (() -> Unit)?, content: @Composable () -> Unit) {
    val state = rememberSwipeToDismissBoxState()
    LaunchedEffect(state.currentValue) {
        when (state.currentValue) {
            SwipeToDismissBoxValue.EndToStart -> onDone?.invoke()
            SwipeToDismissBoxValue.StartToEnd -> onRemind?.invoke()
            SwipeToDismissBoxValue.Settled -> return@LaunchedEffect
        }
        state.reset()
    }
    SwipeToDismissBox(
        state = state,
        modifier = Modifier.clip(shape),
        enableDismissFromStartToEnd = onRemind != null,
        enableDismissFromEndToStart = onDone != null,
        backgroundContent = {
            if (state.dismissDirection == SwipeToDismissBoxValue.StartToEnd) {
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.secondaryContainer)) {
                    SwipeLabel(Alignment.CenterStart, Icons.Outlined.Schedule, stringResource(R.string.inbox_action_remind), MaterialTheme.colorScheme.onSecondaryContainer)
                }
            } else {
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primary)) {
                    SwipeLabel(Alignment.CenterEnd, Icons.Filled.Check, stringResource(R.string.inbox_action_done), MaterialTheme.colorScheme.onPrimary)
                }
            }
        },
    ) { content() }
}

@Composable
private fun BoxScope.SwipeLabel(align: Alignment, icon: ImageVector, text: String, color: Color) {
    Row(Modifier.align(align).padding(horizontal = 24.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = color)
        Spacer(Modifier.width(8.dp))
        Text(text, color = color, style = MaterialTheme.typography.labelLarge)
    }
}
