package ai.linedesk.app

import ai.linedesk.app.store.LiveCall
import ai.linedesk.app.store.LivePhase
import ai.linedesk.app.store.LiveProblem
import ai.linedesk.app.store.Store
import ai.linedesk.app.ui.LinedeskRoot
import ai.linedesk.app.ui.LocalPlatform
import ai.linedesk.app.ui.Nav
import ai.linedesk.app.ui.NoPlatform
import ai.linedesk.app.ui.OpenCall
import ai.linedesk.app.ui.Platform
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Listen / Take over on the call page against the stub server and a fake LiveKit room: the buttons and the error texts. */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class LiveCallTest {
    @get:Rule val rule = createComposeRule()

    private class Mic(val allowed: Boolean) : Platform by NoPlatform {
        var asked = 0
        override fun askMicrophone(done: (Boolean) -> Unit) {
            asked++
            done(allowed)
        }
    }

    private fun open(h: Harness, mic: Mic = Mic(true)): Store {
        val store = runBlocking { h.signedIn() }
        rule.setContent {
            CompositionLocalProvider(LocalPlatform provides mic) {
                LinedeskRoot(store, PushOn, onUseServer = {}, nav = Nav(call = OpenCall("call_live", listOf("call_live"))))
            }
        }
        rule.waitUntil(5_000) { rule.onAllNodes(hasTestTag("listen")).fetchSemanticsNodes().isNotEmpty() }
        return store
    }

    private fun waitText(text: String) =
        rule.waitUntil(5_000) { rule.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty() }

    @Test fun listenThenTakeOverThenHangUp() {
        val h = Harness()
        val mic = Mic(true)
        val store = open(h, mic)

        rule.onNodeWithTag("listen").performClick()
        waitText("Listening. The caller can't hear you.")
        rule.onNodeWithTag("stopListening").assertExists()
        assertEquals("wss://livekit.demo.linedesk.test", h.rooms.made.single().url)
        assertFalse(h.rooms.made.single().microphone)

        rule.onNodeWithTag("takeOver").performClick()
        waitText("You're on the call")
        rule.onNodeWithText("The caller hears you. This part of the call is not recorded.", substring = true).assertExists()
        assertEquals(1, mic.asked)
        val talking = h.rooms.made.last()
        assertTrue(talking.microphone)
        // The listening room was left for the take-over's.
        assertFalse(h.rooms.made.first().connected)
        assertTrue(h.server.actions.map { it.first }.containsAll(listOf("call.listen", "call.takeOver")))

        rule.onNodeWithTag("mute").performClick()
        rule.waitUntil(5_000) { !talking.microphone }
        rule.onNodeWithText("Unmute").assertExists()

        rule.onNodeWithTag("hangUp").performClick()
        rule.waitUntil(5_000) { rule.onAllNodes(hasTestTag("listen")).fetchSemanticsNodes().isNotEmpty() }
        assertFalse(talking.connected)
        assertEquals(LivePhase.Idle, store.live.state.value.phase)
    }

    @Test fun notSetUpOnTheServer() {
        val h = Harness()
        h.server.liveRefusal = "Live calls are not configured on this server"
        open(h)
        rule.onNodeWithTag("listen").performClick()
        waitText("Listening in isn't set up on this server yet.")
    }

    @Test fun microphoneRefused() {
        val h = Harness()
        open(h, Mic(false))
        rule.onNodeWithTag("takeOver").performClick()
        waitText("Microphone access is off.")
        assertTrue(h.server.actions.none { it.first == "call.takeOver" })
    }

    @Test fun assistantRefusesTheHandOff() {
        val h = Harness(rooms = FakeRooms(handOff = "refused"))
        open(h)
        rule.onNodeWithTag("takeOver").performClick()
        waitText("The assistant couldn't hand this call over right now.")
        assertFalse(h.rooms.made.single().connected)
    }

    @Test fun onlyWithCallWrite() {
        val h = Harness()
        h.server.permissions = listOf("call:read")
        val store = runBlocking { h.signedIn() }
        rule.setContent {
            CompositionLocalProvider(LocalPlatform provides NoPlatform) {
                LinedeskRoot(store, PushOn, onUseServer = {}, nav = Nav(call = OpenCall("call_live", listOf("call_live"))))
            }
        }
        rule.waitUntil(5_000) { rule.onAllNodes(hasTestTag("callPage")).fetchSemanticsNodes().isNotEmpty() }
        assertTrue(rule.onAllNodes(hasTestTag("listen")).fetchSemanticsNodes().isEmpty())
        assertTrue(rule.onAllNodes(hasTestTag("takeOver")).fetchSemanticsNodes().isEmpty())
    }

    @Test fun serverWords() {
        assertEquals(LiveProblem.NotSetUp, LiveCall.joinProblem("Live calls are not configured"))
        assertEquals(LiveProblem.NotSetUp, LiveCall.joinProblem("LiveKit is not set up"))
        assertEquals(LiveProblem.Ended, LiveCall.joinProblem("This call has ended"))
        assertEquals(LiveProblem.Ended, LiveCall.joinProblem("Call not found"))
        val took = "Janik already took this call."
        assertEquals(LiveProblem.Words(took), LiveCall.joinProblem(took))
        assertEquals(LiveProblem.JoinFailed, LiveCall.joinProblem("twirp error: internal"))
    }
}
