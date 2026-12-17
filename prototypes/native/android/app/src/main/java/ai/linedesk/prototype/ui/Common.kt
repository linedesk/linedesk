package ai.linedesk.prototype.ui

import ai.linedesk.prototype.demo.Call
import ai.linedesk.prototype.demo.initials
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.sin

/** The screens every variant draws. */
enum class Screen { Inbox, Call, Contacts, Settings }

/** One design version. [Screen] draws one screen; [onOpenCall] and [onBack] wire the prototype's navigation. */
interface Variant {
    val key: String
    val title: String

    @Composable
    fun Theme(dark: Boolean, content: @Composable () -> Unit)

    @Composable
    fun Screen(screen: Screen, nav: Nav)
}

class Nav(
    val onOpenCall: (Call) -> Unit = {},
    val onBack: () -> Unit = {},
    val onTab: (Screen) -> Unit = {},
)

@Composable
fun UnreadDot(modifier: Modifier = Modifier, size: Dp = 8.dp) {
    Box(modifier.size(size).clip(CircleShape).background(LocalSignal.current.live))
}

@Composable
fun Initials(name: String, modifier: Modifier = Modifier, size: Dp = 40.dp, shape: Shape = CircleShape, container: Color = MaterialTheme.colorScheme.surfaceContainerHighest) {
    Box(modifier.size(size).clip(shape).background(container), contentAlignment = Alignment.Center) {
        Text(
            initials(name),
            color = androidx.compose.material3.contentColorFor(container).takeOrElse { MaterialTheme.colorScheme.onSurface },
            fontWeight = FontWeight.Medium,
            fontSize = (size.value * 0.38f).sp,
        )
    }
}

/** Expressive avatar: initials on a Material shape (cookie, clover, ...), still greyscale. */
@Composable
fun ShapeInitials(name: String, index: Int, modifier: Modifier = Modifier, size: Dp = 48.dp, container: Color = MaterialTheme.colorScheme.surfaceContainerHighest) {
    val polygons = listOf(MaterialShapes.Cookie9Sided, MaterialShapes.Clover4Leaf, MaterialShapes.Sunny, MaterialShapes.Cookie6Sided, MaterialShapes.Pentagon, MaterialShapes.Gem, MaterialShapes.SoftBurst, MaterialShapes.Arch)
    Initials(name, modifier, size, polygons[index % polygons.size].toShape(), container)
}

/** A fixed, deterministic waveform of the recording; the played part is ink, the rest is grey. */
@Composable
fun Waveform(progress: Float, modifier: Modifier = Modifier, played: Color = MaterialTheme.colorScheme.onSurface, rest: Color = MaterialTheme.colorScheme.outlineVariant, bars: Int = 48) {
    Canvas(modifier) {
        val gap = 2.dp.toPx()
        val w = (size.width - gap * (bars - 1)) / bars
        for (i in 0 until bars) {
            val h = (0.22f + 0.78f * abs(sin(i * 0.61f) * sin(i * 0.23f + 1.3f))) * size.height
            val x = i * (w + gap)
            drawRoundRect(
                color = if (i.toFloat() / bars < progress) played else rest,
                topLeft = Offset(x, (size.height - h) / 2f),
                size = Size(w, h),
                cornerRadius = CornerRadius(w / 2f),
            )
        }
    }
}

@Composable
fun UrgentLabel(modifier: Modifier = Modifier, filled: Boolean = false) {
    val s = LocalSignal.current
    if (filled) {
        Text(
            "Urgent",
            modifier.clip(RoundedCornerShape(6.dp)).background(s.urgentContainer).padding(horizontal = 6.dp, vertical = 2.dp),
            color = s.onUrgentContainer,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
        )
    } else {
        Text("Urgent", modifier, color = s.urgent, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun LiveLabel(modifier: Modifier = Modifier, text: String = "Live") {
    val s = LocalSignal.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        UnreadDot()
        Text(text, color = s.live, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
    }
}

/**
 * A row that swipes: left for Done, right for Remind. [peek] draws the row half-swiped for the screenshots
 * (a settled SwipeToDismissBox cannot be frozen mid-gesture in a still image).
 */
@Composable
fun SwipeRow(peek: Dp = 0.dp, shape: Shape = RoundedCornerShape(0.dp), content: @Composable () -> Unit) {
    if (peek > 0.dp) {
        Box(Modifier.clip(shape)) {
            Box(Modifier.matchParentSize().background(MaterialTheme.colorScheme.primary)) { DoneBackground() }
            Box(Modifier.offset(x = -peek)) { content() }
        }
        return
    }
    val state = rememberSwipeToDismissBoxState()
    SwipeToDismissBox(
        state = state,
        modifier = Modifier.clip(shape),
        backgroundContent = {
            if (state.dismissDirection == SwipeToDismissBoxValue.StartToEnd) {
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.secondaryContainer)) { RemindBackground() }
            } else {
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primary)) { DoneBackground() }
            }
        },
    ) { content() }
}

@Composable
private fun BoxScope.DoneBackground() {
    Row(Modifier.align(Alignment.CenterEnd).padding(end = 24.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("Done", color = MaterialTheme.colorScheme.onPrimary, style = MaterialTheme.typography.labelLarge)
        Spacer(Modifier.width(8.dp))
        Icon(Icons.Filled.Check, null, tint = MaterialTheme.colorScheme.onPrimary)
    }
}

@Composable
private fun BoxScope.RemindBackground() {
    Row(Modifier.align(Alignment.CenterStart).padding(start = 24.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Schedule, null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
        Spacer(Modifier.width(8.dp))
        Text("Remind", color = MaterialTheme.colorScheme.onSecondaryContainer, style = MaterialTheme.typography.labelLarge)
    }
}

@Composable
fun FullSize(content: @Composable BoxScope.() -> Unit) = Box(Modifier.fillMaxSize(), content = content)
