package ai.linedesk.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.delay

/** A fixed clock for the screenshots; null: the phone's clock. */
val LocalFixedNow = staticCompositionLocalOf<Long?> { null }

/** The time now in milliseconds, ticking every second (running times of live calls). */
@Composable
fun rememberNow(): Long {
    LocalFixedNow.current?.let { return it }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1000)
            now = System.currentTimeMillis()
        }
    }
    return now
}
