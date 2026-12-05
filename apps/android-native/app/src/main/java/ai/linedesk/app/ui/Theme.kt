package ai.linedesk.app.ui

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * Brand colours. Dynamic colour is off on purpose: black is the primary, green only for live and unread,
 * red only for urgent and missed. Surfaces are a warm tonal grey ladder, as in the web app's phone layout.
 */
@Immutable
data class Signal(val live: Color, val onLive: Color, val liveContainer: Color, val urgent: Color, val urgentContainer: Color, val onUrgentContainer: Color)

val LocalSignal = staticCompositionLocalOf { lightSignal }

private val lightSignal = Signal(
    live = Color(0xFF15803D),
    onLive = Color.White,
    liveContainer = Color(0xFFDDF3E4),
    urgent = Color(0xFFC62A22),
    urgentContainer = Color(0xFFFBE4E1),
    onUrgentContainer = Color(0xFF7A1410),
)

private val darkSignal = Signal(
    live = Color(0xFF4ADE80),
    onLive = Color(0xFF052E14),
    liveContainer = Color(0xFF12351F),
    urgent = Color(0xFFFF8A80),
    urgentContainer = Color(0xFF4A1512),
    onUrgentContainer = Color(0xFFFFDAD5),
)

val LightBrand: ColorScheme = lightColorScheme(
    primary = Color(0xFF111111),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE4E2DD),
    onPrimaryContainer = Color(0xFF111111),
    inversePrimary = Color(0xFFE8E6E1),
    secondary = Color(0xFF4A4844),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE7E5E0),
    onSecondaryContainer = Color(0xFF1C1B19),
    tertiary = Color(0xFF3A3936),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFE2E0DA),
    onTertiaryContainer = Color(0xFF1C1B19),
    background = Color(0xFFFBFAF8),
    onBackground = Color(0xFF1A1A19),
    surface = Color(0xFFFBFAF8),
    onSurface = Color(0xFF1A1A19),
    surfaceVariant = Color(0xFFE6E4DF),
    onSurfaceVariant = Color(0xFF5E5C58),
    surfaceTint = Color(0xFF111111),
    inverseSurface = Color(0xFF2E2D2B),
    inverseOnSurface = Color(0xFFF3F2EF),
    error = Color(0xFFC62A22),
    onError = Color.White,
    errorContainer = Color(0xFFFBE4E1),
    onErrorContainer = Color(0xFF7A1410),
    outline = Color(0xFF8A8782),
    outlineVariant = Color(0xFFD9D6D0),
    scrim = Color.Black,
    surfaceBright = Color(0xFFFBFAF8),
    surfaceDim = Color(0xFFDCDAD5),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF6F5F2),
    surfaceContainer = Color(0xFFF1EFEB),
    surfaceContainerHigh = Color(0xFFEBE9E5),
    surfaceContainerHighest = Color(0xFFE5E3DE),
)

val DarkBrand: ColorScheme = darkColorScheme(
    primary = Color(0xFFF2F1EE),
    onPrimary = Color(0xFF111111),
    primaryContainer = Color(0xFF3B3A37),
    onPrimaryContainer = Color(0xFFF2F1EE),
    inversePrimary = Color(0xFF111111),
    secondary = Color(0xFFC9C6C0),
    onSecondary = Color(0xFF1C1B19),
    secondaryContainer = Color(0xFF34332F),
    onSecondaryContainer = Color(0xFFE7E5E0),
    tertiary = Color(0xFFD3D0CA),
    onTertiary = Color(0xFF1C1B19),
    tertiaryContainer = Color(0xFF3A3936),
    onTertiaryContainer = Color(0xFFE7E5E0),
    background = Color(0xFF121211),
    onBackground = Color(0xFFE7E5E0),
    surface = Color(0xFF121211),
    onSurface = Color(0xFFE7E5E0),
    surfaceVariant = Color(0xFF3A3936),
    onSurfaceVariant = Color(0xFFB4B1AB),
    surfaceTint = Color(0xFFF2F1EE),
    inverseSurface = Color(0xFFE7E5E0),
    inverseOnSurface = Color(0xFF2E2D2B),
    error = Color(0xFFFF8A80),
    onError = Color(0xFF4A0905),
    errorContainer = Color(0xFF4A1512),
    onErrorContainer = Color(0xFFFFDAD5),
    outline = Color(0xFF8E8B85),
    outlineVariant = Color(0xFF3F3E3B),
    scrim = Color.Black,
    surfaceBright = Color(0xFF393836),
    surfaceDim = Color(0xFF121211),
    surfaceContainerLowest = Color(0xFF0D0D0C),
    surfaceContainerLow = Color(0xFF1A1A19),
    surfaceContainer = Color(0xFF1F1E1D),
    surfaceContainerHigh = Color(0xFF292826),
    surfaceContainerHighest = Color(0xFF343331),
)

/** Version B "Cards": rounder shapes than Material's defaults. */
private val cardShapes = Shapes(
    small = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
    medium = androidx.compose.foundation.shape.RoundedCornerShape(20.dp),
    large = androidx.compose.foundation.shape.RoundedCornerShape(28.dp),
)

/** The app's theme: the brand colours in light and dark, never the wallpaper's dynamic colours. */
@Composable
fun LinedeskTheme(dark: Boolean = androidx.compose.foundation.isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val scheme = if (dark) DarkBrand else LightBrand
    CompositionLocalProvider(LocalSignal provides if (dark) darkSignal else lightSignal) {
        MaterialTheme(colorScheme = scheme, motionScheme = MotionScheme.standard(), shapes = cardShapes, typography = Typography(), content = content)
    }
}
