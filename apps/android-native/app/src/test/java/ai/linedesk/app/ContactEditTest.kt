package ai.linedesk.app

import ai.linedesk.app.ui.LocalPlatform
import ai.linedesk.app.ui.ContactPage
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Editing a contact goes through `contact.update` in the outbox, shows at once and sends only what changed. */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class ContactEditTest {
    @get:Rule val rule = createComposeRule()

    @Test fun storeSendsOnlyChangedFields() {
        val h = Harness()
        val store = runBlocking { h.signedIn() }
        val sarah = store.state.value.contacts.getValue("c_sarah")
        store.updateContact(sarah, " Sarah W. ", "Whitfield Bakery", "", sarah.address ?: "", "")
        val c = store.state.value.contacts.getValue("c_sarah")
        assertEquals("Sarah W.", c.name)
        assertEquals("Whitfield Bakery", c.company)
        assertNull(c.email)
        runBlocking { store.flush() }
        val body = h.server.actions.single { it.first == "contact.update" }.second
        assertTrue(body.contains("\"contactId\":\"c_sarah\""))
        assertTrue(body.contains("\"email\":null"))
        assertFalse(body.contains("address"))
        assertFalse(body.contains("\"note\""))
    }

    @Test fun nothingChangedSendsNothing() {
        val h = Harness()
        val store = runBlocking { h.signedIn() }
        val sarah = store.state.value.contacts.getValue("c_sarah")
        store.updateContact(sarah, sarah.name ?: "", sarah.company ?: "", sarah.email ?: "", sarah.address ?: "", sarah.note ?: "")
        runBlocking { store.flush() }
        assertTrue(h.server.actions.none { it.first == "contact.update" })
    }

    @Test fun editorSaves() {
        val h = Harness()
        val store = runBlocking { h.signedIn() }
        rule.setContent {
            val state by store.state.collectAsState()
            CompositionLocalProvider(LocalPlatform provides DemoPlatform) { ContactPage(state, store, "c_sarah", onOpenCall = {}, onBack = {}) }
        }
        rule.onNodeWithTag("editContact").performClick()
        rule.onNodeWithTag("contactName").performTextClearance()
        rule.onNodeWithTag("contactName").performTextInput("Sarah Whitfield-Grant")
        rule.onNodeWithTag("saveContact").performClick()
        rule.waitUntil(5_000) { h.server.actions.any { it.first == "contact.update" } }
        assertEquals("Sarah Whitfield-Grant", store.state.value.contacts.getValue("c_sarah").name)
        assertTrue(rule.onAllNodes(hasTestTag("saveContact")).fetchSemanticsNodes().isEmpty())
    }
}
