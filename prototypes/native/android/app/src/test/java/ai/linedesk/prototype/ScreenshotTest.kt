package ai.linedesk.prototype

import ai.linedesk.prototype.ui.Nav
import ai.linedesk.prototype.ui.PhoneFrame
import ai.linedesk.prototype.ui.PredictiveBackFrame
import ai.linedesk.prototype.ui.Screen
import ai.linedesk.prototype.ui.Variant
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Renders every variant on a Pixel 9 (1080 x 2424 px, 420 dpi): inbox, call, contacts and settings in light,
 * the inbox in dark, and one frame of the predictive back gesture from a call to the inbox.
 * Run: ./gradlew :app:recordRoborazziDebug  (pictures land in app/screenshots/).
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h923dp-420dpi")
class ScreenshotTest {
    private fun shot(v: Variant, name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        captureRoboImage("screenshots/${v.key}-$name.png") {
            v.Theme(dark) { Box(Modifier.fillMaxSize()) { PhoneFrame { content() } } }
        }
    }

    private fun render(v: Variant) {
        val nav = Nav()
        shot(v, "1-inbox") { v.Screen(Screen.Inbox, nav) }
        shot(v, "2-call") { v.Screen(Screen.Call, nav) }
        shot(v, "3-contacts") { v.Screen(Screen.Contacts, nav) }
        shot(v, "4-settings") { v.Screen(Screen.Settings, nav) }
        shot(v, "5-inbox-dark", dark = true) { v.Screen(Screen.Inbox, nav) }
        shot(v, "6-back") { PredictiveBackFrame(behind = { v.Screen(Screen.Inbox, nav) }, front = { v.Screen(Screen.Call, nav) }) }
    }

    @Test fun variantA() = render(variants.first { it.key == "A" })

    @Test fun variantB() = render(variants.first { it.key == "B" })

    @Test fun variantC() = render(variants.first { it.key == "C" })

    @Test fun variantD() = render(variants.first { it.key == "D" })
}
