package ai.linedesk.prototype

import ai.linedesk.prototype.ui.Nav
import ai.linedesk.prototype.ui.Screen
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** The prototype on a device: one variant at a time; the small button at the top right switches variants. */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            var index by rememberSaveable { mutableIntStateOf(0) }
            var tab by rememberSaveable { mutableStateOf(Screen.Inbox) }
            var inCall by rememberSaveable { mutableStateOf(false) }
            val variant = variants[index]
            BackHandler(enabled = inCall) { inCall = false }
            variant.Theme(isSystemInDarkTheme()) {
                Box(Modifier.fillMaxSize()) {
                    val nav = Nav(onOpenCall = { inCall = true }, onBack = { inCall = false }, onTab = { tab = it })
                    variant.Screen(if (inCall) Screen.Call else tab, nav)
                    SmallFloatingActionButton(
                        onClick = { index = (index + 1) % variants.size },
                        modifier = Modifier.align(Alignment.TopEnd).safeDrawingPadding().padding(top = 64.dp, end = 8.dp),
                    ) { Text(variant.key) }
                }
            }
        }
    }
}
