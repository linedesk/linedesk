package ai.linedesk.app

import ai.linedesk.app.api.ApiClient
import ai.linedesk.app.api.KeystoreVault
import ai.linedesk.app.api.MemoryVault
import ai.linedesk.app.store.Phase
import ai.linedesk.app.store.PushBridge
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The findings of the security review of the Android app (PR description, "Security review"), one test each where cheap. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36])
class SecurityTest {
    private class FakePush : PushBridge {
        var token: String? = "tok123"
        var released = 0
        override suspend fun registerAgain(api: ApiClient) {}
        override fun release(always: Boolean): String? {
            if (always || token != null) released++
            return token.also { token = null }
        }
    }

    /** M1: a sign-out without a connection stops push now and reaches the server once it answers again. */
    @Test fun offlineSignOutIsSentLater() {
        val h = Harness()
        val push = FakePush()
        h.store.push = push
        runBlocking { h.signedIn() }
        h.server.offline = true
        runBlocking { h.store.signOut() }
        assertEquals(Phase.SignedOut, h.store.state.value.phase)
        assertEquals(1, push.released)
        assertTrue(!h.api.hasSession)

        h.server.offline = false
        h.server.requests.clear()
        h.server.actions.clear()
        h.server.cookies.clear()
        runBlocking { h.store.finishSignOuts() }
        assertEquals(listOf("POST" to "/v1/actions/push.unsubscribe", "POST" to "/api/auth/sign-out"), h.server.requests)
        assertTrue(h.server.actions.single().second.contains("fcm:tok123"))
        assertTrue(h.server.cookies.all { it.second?.contains("session_token=demo") == true })

        // Sent once: nothing left.
        h.server.requests.clear()
        runBlocking { h.store.finishSignOuts() }
        assertTrue(h.server.requests.isEmpty())
    }

    /** L1: writes of a session the server ended (401) do not stay for the next one. */
    @Test fun outboxGoesWithTheSession() {
        val h = Harness()
        val store = runBlocking { h.signedIn() }
        h.server.offline = true
        store.markDone(store.state.value.call("call_sarah")!!)
        assertEquals(1, h.outbox.load().size)
        h.server.offline = false
        h.server.signedIn = false
        runBlocking { store.flush() }
        assertEquals(Phase.SignedOut, store.state.value.phase)
        assertTrue(h.outbox.load().isEmpty())
    }

    /** L2: the session goes only to the origin that set it (scheme, host and port); a Secure cookie never over http. */
    @Test fun cookiesBoundToOrigin() {
        val client = OkHttpClient.Builder().addInterceptor(
            Interceptor { chain ->
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .addHeader("Set-Cookie", "a.session_token=s; Path=/; Secure; HttpOnly")
                    .addHeader("Set-Cookie", "b=plain; Path=/")
                    .body("{}".toResponseBody("application/json".toMediaType())).build()
            },
        ).build()
        val api = ApiClient("https://demo.linedesk.test", MemoryVault(), client)
        runBlocking { api.send("GET", "/api/auth/get-session") }
        assertEquals("a.session_token=s; b=plain", api.cookieHeader("https://demo.linedesk.test/v1/me".toHttpUrl()))
        assertEquals("", api.cookieHeader("https://demo.linedesk.test:8443/v1/me".toHttpUrl()))
        assertEquals("", api.cookieHeader("https://other.linedesk.test/v1/me".toHttpUrl()))

        val local = ApiClient("http://localhost:3100", MemoryVault(), client)
        runBlocking { local.send("GET", "/api/auth/get-session") }
        assertEquals("b=plain", local.cookieHeader("http://localhost:3100/v1/me".toHttpUrl()))
    }

    /** L5: a Keystore that refuses (Robolectric has none) does not crash; the value lives for this run only. */
    @Test fun vaultWithoutKeystore() {
        val vault = KeystoreVault(ApplicationProvider.getApplicationContext())
        vault["cookies"] = "x"
        assertEquals("x", vault["cookies"])
        vault["cookies"] = null
        assertEquals(null, vault["cookies"])
    }
}
