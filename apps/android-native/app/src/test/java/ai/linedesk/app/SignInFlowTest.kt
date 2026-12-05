package ai.linedesk.app

import ai.linedesk.app.ui.LinedeskRoot
import ai.linedesk.app.ui.LocalPlatform
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** End to end against the stub server: sign in with an email code, open a call from the inbox, step to the next, mark it done. */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class SignInFlowTest {
    @get:Rule val rule = createComposeRule()

    @Test fun signInOpenStepDone() {
        val h = Harness()
        runBlocking { h.store.start() }
        rule.setContent {
            CompositionLocalProvider(LocalPlatform provides DemoPlatform) { LinedeskRoot(h.store, PushOn, onUseServer = {}) }
        }
        rule.onNodeWithTag("email").performTextInput("mike@brightwater.example")
        rule.onNodeWithTag("continue").performClick()
        rule.waitUntil(10_000) { rule.onAllNodes(hasTestTag("code")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag("code").performTextInput("123456")
        rule.onNodeWithTag("signIn").performClick()
        rule.waitUntil(10_000) { rule.onAllNodes(hasTestTag("inbox")).fetchSemanticsNodes().isNotEmpty() }
        // Read sync fills the inbox (the long poll is off in tests: pull to refresh reads).
        runBlocking { h.store.refresh() }
        rule.waitUntil(10_000) { rule.onAllNodes(hasTestTag("call-call_sarah")).fetchSemanticsNodes().isNotEmpty() }

        rule.onNodeWithTag("call-call_sarah").performClick()
        rule.waitUntil(5_000) { rule.onAllNodes(hasText("2 of 10")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag("next").performClick()
        rule.waitUntil(5_000) { rule.onAllNodes(hasText("3 of 10")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag("done").performClick()
        rule.waitUntil(5_000) { h.server.actions.any { it.first == "call.markDone" } }

        assertTrue(h.server.actions.any { it.first == "call.markRead" && it.second.contains("call_sarah") })
        assertEquals("done", h.store.state.value.call("call_linda")?.inboxState)
    }
}
