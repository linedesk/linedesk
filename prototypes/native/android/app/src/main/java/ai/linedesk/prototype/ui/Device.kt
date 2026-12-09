package ai.linedesk.prototype.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Battery5Bar
import androidx.compose.material.icons.filled.SignalCellular4Bar
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Edge-to-edge insets. In the app these are the real system bars; in the JVM screenshots there are no system
 * bars, so [PhoneFrame] provides Pixel 9 sized ones and draws the status bar and the gesture handle on top.
 */
val LocalAppInsets = staticCompositionLocalOf<WindowInsets?> { null }

/** True in the screenshots: endless animations (loading indicators, waves) draw one still frame instead. */
val LocalStill = staticCompositionLocalOf { false }

@Composable
fun appInsets(): WindowInsets = LocalAppInsets.current ?: WindowInsets.systemBars

@Composable
fun PhoneFrame(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalAppInsets provides WindowInsets(top = 40.dp, bottom = 20.dp), LocalStill provides true) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
            content()
            StatusBar(Modifier.align(Alignment.TopCenter))
            Box(
                Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp).width(108.dp).height(4.dp)
                    .clip(CircleShape).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.85f)),
            )
        }
    }
}

@Composable
private fun StatusBar(modifier: Modifier) {
    val ink = MaterialTheme.colorScheme.onSurface
    Row(
        modifier.fillMaxWidth().height(40.dp).padding(horizontal = 24.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("9:41", color = ink, fontSize = 14.sp, fontWeight = FontWeight.Medium)
        Spacer(Modifier.weight(1f))
        Box(Modifier.size(12.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.9f)))
        Spacer(Modifier.weight(1f))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Icon(Icons.Filled.Wifi, null, Modifier.size(16.dp), tint = ink)
            Icon(Icons.Filled.SignalCellular4Bar, null, Modifier.size(16.dp), tint = ink)
            Icon(Icons.Filled.Battery5Bar, null, Modifier.size(16.dp), tint = ink)
        }
    }
}

/**
 * A frame of the predictive back gesture (Android 16): the page the user leaves shrinks with rounded corners
 * and moves toward the swipe edge, the page below shows behind a scrim.
 */
@Composable
fun PredictiveBackFrame(progress: Float = 0.55f, behind: @Composable () -> Unit, front: @Composable () -> Unit) {
    val scale = 1f - 0.1f * progress
    Box(Modifier.fillMaxSize()) {
        behind()
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.32f * (1f - progress))))
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                scaleX = scale
                scaleY = scale
                translationX = 28.dp.toPx() * progress
            }.shadow(12.dp, RoundedCornerShape(36.dp)).clip(RoundedCornerShape(36.dp)),
        ) { front() }
        Surface(
            Modifier.align(Alignment.CenterStart).padding(start = 8.dp).size(40.dp),
            shape = CircleShape,
            color = MaterialTheme.colorScheme.inverseSurface,
            contentColor = MaterialTheme.colorScheme.inverseOnSurface,
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, null, Modifier.size(20.dp))
            }
        }
    }
}
