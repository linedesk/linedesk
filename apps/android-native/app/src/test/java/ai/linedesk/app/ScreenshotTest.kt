package ai.linedesk.app

import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.InboxView
import ai.linedesk.app.store.Store
import ai.linedesk.app.ui.LinedeskRoot
import ai.linedesk.app.ui.LocalFixedNow
import ai.linedesk.app.ui.LocalPlatform
import ai.linedesk.app.ui.Nav
import ai.linedesk.app.ui.NoPlatform
import ai.linedesk.app.ui.OpenCall
import ai.linedesk.app.ui.Platform
import ai.linedesk.app.ui.PushSwitch
import ai.linedesk.app.ui.Tab
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.util.TimeZone

/** Push on, as after the person turned it on. */
object PushOn : PushSwitch {
    override val available = true
    override val on = true
    override val denied = false
    override suspend fun set(on: Boolean) = Unit
}

object DemoPlatform : Platform by NoPlatform {
    override val appVersion = "2.0.0"
}

/**
 * The real screens against the stub server with the demo business, signed in as Mike Brennan: inbox, call (1 of N),
 * contacts, a contact, search, settings, the inbox in dark, sign-in, and a tablet with the list and the call side by
 * side. Run: ./gradlew :app:recordRoborazziDebug (pictures land in app/screenshots/).
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class ScreenshotTest {
    private lateinit var store: Store

    @Before fun setUp() {
        TimeZone.setDefault(TimeZone.getTimeZone("America/Los_Angeles"))
        store = runBlocking { Harness().signedIn() }
    }

    /** Each picture from a fresh sign-in: what one picture did (opening a call marks it read) never shows in the next. */
    private fun shot(name: String, nav: Nav = Nav(), s: Store = runBlocking { Harness().signedIn() }) {
        captureRoboImage("screenshots/$name.png") { App(s, nav) }
    }

    @Composable
    private fun App(s: Store, nav: Nav) {
        CompositionLocalProvider(LocalPlatform provides DemoPlatform, LocalFixedNow provides DemoData.now.toEpochMilli() + 37_000) {
            LinedeskRoot(s, PushOn, onUseServer = {}, nav = nav)
        }
    }

    private fun needsYou() = Inbox.list(store.state.value.calls, InboxView.You).map { it.id }

    @Test fun phone() {
        shot("1-inbox")
        shot("2-call", Nav(call = OpenCall("call_sarah", needsYou())))
        shot("3-contacts", Nav(tab = Tab.Contacts))
        shot("4-settings", Nav(tab = Tab.Settings))
        shot("5-contact", Nav(tab = Tab.Contacts, contact = "c_sarah"))
        shot("6-search", Nav(search = true))
        shot("7-handled", Nav(view = InboxView.Ai))
        shot("8-sign-in", s = Harness().store.also { runBlocking { it.start() } })
    }

    /** A live call: Listen / Take over, then on the call after taking it over (the fake room hands it over at once). */
    @Test fun live() {
        val live = Nav(call = OpenCall("call_live", listOf("call_live")))
        shot("12-live-call", live)
        val talking = runBlocking { Harness().signedIn() }
        runBlocking { talking.live.takeOver(talking.state.value.call("call_live")!!) { true } }
        shot("13-live-talking", live, talking)
        val inbox = runBlocking { Harness().signedIn() }
        runBlocking { inbox.live.listen(inbox.state.value.call("call_live")!!) }
        shot("14-live-listening-bar", Nav(tab = Tab.Contacts), inbox)
    }

    @Test fun dark() {
        RuntimeEnvironment.setQualifiers("+night")
        shot("9-inbox-dark")
        shot("10-call-dark", Nav(call = OpenCall("call_sarah", needsYou())))
    }

    @Config(qualifiers = "w1280dp-h800dp-240dpi")
    @Test fun tablet() {
        shot("11-tablet", Nav(call = OpenCall("call_sarah", needsYou())))
    }
}
