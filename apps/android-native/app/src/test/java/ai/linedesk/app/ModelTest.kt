package ai.linedesk.app

import ai.linedesk.app.api.ApiError
import ai.linedesk.app.api.Pkce
import ai.linedesk.app.api.ShapeStream
import ai.linedesk.app.api.Timestamp
import ai.linedesk.app.api.json
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.CallStatus
import ai.linedesk.app.model.Format
import ai.linedesk.app.model.Inbox
import ai.linedesk.app.model.InboxView
import ai.linedesk.app.model.ReminderPreset
import ai.linedesk.app.model.Reminders
import ai.linedesk.app.model.Segment
import ai.linedesk.app.store.Phase
import ai.linedesk.app.ui.normalizeServer
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.ZoneId

@RunWith(AndroidJUnit4::class)
@Config(sdk = [36])
class ModelTest {
    private fun call(vararg fields: Pair<String, String>): Call = Call.from(
        mapOf("id" to "c1", "from_number" to "+15035550142", "started_at" to "2026-12-03 09:38:00.123456+00")
            .plus(fields).mapValues { JsonPrimitive(it.value) },
    )!!

    @Test fun timestamps() {
        val expected = Instant.parse("2026-12-03T09:38:00.123456Z")
        assertEquals(expected, Timestamp.parse("2026-12-03 09:38:00.123456+00"))
        assertEquals(Instant.parse("2026-12-03T09:38:00.123Z"), Timestamp.parse("2026-12-03T09:38:00.123Z"))
        assertEquals(Instant.parse("2026-12-03T09:38:00Z"), Timestamp.parse("2026-12-03T10:38:00+01:00"))
        assertEquals(Instant.parse("2026-12-03T09:38:00Z"), Timestamp.parse("2026-12-03 09:38:00"))
        assertNull(Timestamp.parse("not a time"))
    }

    @Test fun rowsAsReadSyncSendsThem() {
        val c = call(
            "unread" to "true", "duration_sec" to "134", "urgency" to "urgent",
            "action_items" to """[{"text":"Call back","done":true},{"text":"Send a tech","done":false}]""",
        )
        assertTrue(c.unread)
        assertEquals(134, c.durationSec)
        assertTrue(c.isUrgent)
        assertEquals("Send a tech", c.nextStep)
        assertTrue(call("unread" to "t").unread)
        assertNull(Call.from(mapOf("id" to JsonPrimitive("x"))))
    }

    @Test fun format() {
        assertEquals("(503) 555-0142", Format.phone("+15035550142"))
        assertEquals("+4930123456", Format.phone("+4930123456"))
        assertEquals("2:14", Format.duration(134))
        assertEquals("1:02:05", Format.duration(3725))
        assertEquals("MB", Format.initials("Mike Brennan"))
        assertEquals("#", Format.initials(null))
    }

    @Test fun views() {
        val now = Instant.now()
        assertEquals(InboxView.Ai, Inbox.view(call("outcome" to "booked"), now))
        assertTrue(Inbox.contains(InboxView.All, InboxView.Ai) && Inbox.contains(InboxView.All, InboxView.You))
        assertFalse(Inbox.contains(InboxView.All, InboxView.Spam) || Inbox.contains(InboxView.Ai, InboxView.You))
        assertEquals(InboxView.You, Inbox.view(call("outcome" to "callback"), now))
        assertEquals(InboxView.You, Inbox.view(call("urgency" to "urgent", "outcome" to "booked"), now))
        assertEquals(InboxView.You, Inbox.view(call("status" to "live"), now))
        assertEquals(InboxView.Spam, Inbox.view(call("outcome" to "spam"), now))
        // A test call from the app never needs a person (us-44).
        assertEquals(InboxView.Ai, Inbox.view(call("source" to "test", "urgency" to "urgent", "outcome" to "callback"), now))
        assertEquals(InboxView.Done, Inbox.view(call("inbox_state" to "done"), now))
        assertEquals(InboxView.Reminders, Inbox.view(call("reminder_at" to Timestamp.iso(now.plusSeconds(3600))), now))
        assertEquals(InboxView.Ai, Inbox.view(call("reminder_at" to Timestamp.iso(now.minusSeconds(3600)), "outcome" to "booked"), now))
    }

    @Test fun statusAndCallBack() {
        val hangup = call("outcome" to "hangup")
        assertEquals(CallStatus.Missed, Inbox.status(hangup))
        assertEquals(CallStatus.HungUp, Inbox.status(hangup, listOf(Segment("s", "c1", "agent", "Hi", 0))))
        assertEquals("+15035550142", Inbox.callBackNumber(hangup, null))
        assertNull(Inbox.callBackNumber(call("outcome" to "spam"), null))
        assertNull(Inbox.callBackNumber(call("from_number" to "anonymous"), null))
    }

    @Test fun reminderTimes() {
        val zone = ZoneId.of("America/Los_Angeles")
        // Thursday 9:41 AM: later today, tomorrow, in two days, Monday, in a month; all mornings at 8:00.
        val options = Reminders.options(Instant.parse("2026-12-03T17:41:00Z"), zone)
        assertEquals(ReminderPreset.LaterToday, options.first().preset)
        assertEquals(5, options.size)
        val monday = options.first { it.preset == ReminderPreset.NextWeek }.at.atZone(zone)
        assertEquals(java.time.DayOfWeek.MONDAY, monday.dayOfWeek)
        assertEquals(8, monday.hour)
        // At 5 PM "Later today" would land after 7 PM: not offered.
        assertFalse(Reminders.options(Instant.parse("2026-12-04T01:00:00Z"), zone).any { it.preset == ReminderPreset.LaterToday })
    }

    @Test fun shapeMessages() {
        val s = ShapeStream("calls")
        assertEquals(ShapeStream.Applied.Changed, s.apply(json.parseToJsonElement("""{"key":"k1","value":{"id":"a","title":"x"},"headers":{"operation":"insert"}}""")))
        s.apply(json.parseToJsonElement("""{"key":"k1","value":{"title":"y"},"headers":{"operation":"update"}}"""))
        assertEquals("y", s.rows["k1"]!!["title"]!!.toString().trim('"'))
        assertEquals("a", s.rows["k1"]!!["id"]!!.toString().trim('"'))
        s.apply(json.parseToJsonElement("""{"key":"k1","headers":{"operation":"delete"}}"""))
        assertTrue(s.rows.isEmpty())
        assertEquals(ShapeStream.Applied.Refetch, s.apply(json.parseToJsonElement("""{"headers":{"control":"must-refetch"}}""")))
        assertEquals(ShapeStream.Applied.UpToDate, s.apply(json.parseToJsonElement("""{"headers":{"control":"up-to-date"}}""")))
    }

    @Test fun pkce() {
        val v = Pkce.verifier()
        assertTrue(Pkce.isToken(v))
        assertTrue(Pkce.isToken(Pkce.challenge(v)))
        // RFC 7636, appendix B.
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", Pkce.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
        assertFalse(Pkce.isToken("short"))
    }

    @Test fun servers() {
        assertEquals("https://linedesk.example.com", normalizeServer("linedesk.example.com/"))
        assertEquals("https://x.example:8443", normalizeServer("https://x.example:8443/app"))
        assertNull(normalizeServer("http://x.example"))
    }

    @Test fun signInReadSyncAndViews() = runBlocking {
        val h = Harness()
        val store = h.signedIn()
        val s = store.state.value
        assertEquals(Phase.Ready, s.phase)
        assertEquals("Brightwater Plumbing & Heating", s.workspaceName)
        assertEquals("Maya", s.assistantName())
        assertTrue(s.loaded)
        assertEquals(listOf("call_live", "call_sarah", "call_linda"), Inbox.list(s.calls, InboxView.You).map { it.id }.take(3))
        assertEquals(6, s.segments["call_sarah"]?.size)
        // Every /v1 request carries the workspace; the session cookie only goes to the server that set it.
        assertTrue(h.server.requests.any { it.second == "/v1/shape/calls" })
        assertEquals("", h.api.cookieHeader(okhttp3.HttpUrl.Builder().scheme("https").host("other.example").build()))
        assertTrue(h.api.cookieHeader(h.api.url("/v1/me")).contains("session_token=demo"))
    }

    @Test fun actionsShowAtOnceAndGoThroughTheRegistry() = runBlocking {
        val h = Harness()
        val store = h.signedIn()
        val sarah = store.state.value.call("call_sarah")!!
        store.markDone(sarah)
        store.flush()
        assertEquals("done", store.state.value.call("call_sarah")!!.inboxState)
        assertEquals("call.markDone", h.server.actions.last().first)
        assertTrue(h.server.actions.last().second.contains("\"callId\":\"call_sarah\""))
    }

    @Test fun outboxKeepsWritesWhileOffline() = runBlocking {
        val h = Harness()
        val store = h.signedIn()
        h.server.offline = true
        store.markDone(store.state.value.call("call_linda")!!)
        store.flush()
        assertEquals("done", store.state.value.call("call_linda")!!.inboxState)
        assertEquals(1, h.outbox.entries.size)
        assertTrue(store.state.value.offline)
        // Back online: the write goes out once, with the same idempotency key.
        h.server.offline = false
        store.flush()
        assertTrue(h.outbox.entries.isEmpty())
        assertEquals(1, h.server.actions.count { it.first == "call.markDone" })
    }

    @Test fun refusedWriteIsTakenBack() = runBlocking {
        val h = Harness()
        val store = h.signedIn()
        h.server.refuseActions = 403
        store.markSpam(store.state.value.call("call_priya")!!)
        store.flush()
        assertEquals("callback", store.state.value.call("call_priya")!!.outcome)
        assertTrue(store.state.value.notice is ApiError.Refused)
        assertTrue(h.outbox.entries.isEmpty())
    }

    @Test fun offlineStartKeepsTheSession() = runBlocking {
        val h = Harness()
        h.signedIn()
        h.server.offline = true
        // A new start with the same vault: the session stays, the last workspace shows.
        val store2 = ai.linedesk.app.store.Store(h.api, h.store.auth, h.vault, h.outbox, h.scope, follow = false)
        store2.start()
        assertEquals(Phase.Ready, store2.state.value.phase)
        assertTrue(store2.state.value.offline)
        assertEquals("Brightwater Plumbing & Heating", store2.state.value.workspaceName)
        assertTrue(h.api.hasSession)
    }
}
