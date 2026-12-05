package ai.linedesk.app

import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer

/**
 * A Linedesk server inside the tests: the same endpoints the app uses, answered with the demo business. Any email
 * signs in with any six-digit code. Keeps every request it got, so a test can check what the app sent.
 */
class StubServer {
    var signedIn = false
    val requests = mutableListOf<Pair<String, String>>()
    val actions = mutableListOf<Pair<String, String>>()
    /** The Cookie header of every request, by path. */
    val cookies = mutableListOf<Pair<String, String?>>()
    /** Make every request fail like a lost connection. */
    var offline = false
    /** Refuse actions with this status. */
    var refuseActions: Int? = null
    /** The member's permissions (`/v1/me`). */
    var permissions = listOf("call:read", "call:write", "contact:write")
    /** call.listen / call.takeOver refuse with these words (as the API's live-call errors). */
    var liveRefusal: String? = null

    val client: OkHttpClient = OkHttpClient.Builder().followRedirects(false).addInterceptor(Interceptor { chain -> answer(chain) }).build()

    private fun answer(chain: Interceptor.Chain): Response {
        val req = chain.request()
        if (offline) throw java.io.IOException("offline")
        val path = req.url.encodedPath
        val body = req.body?.let { b -> Buffer().also { b.writeTo(it) }.readUtf8() } ?: ""
        requests += req.method to path
        cookies += path to req.header("Cookie")
        fun json(text: String, status: Int = 200, headers: Map<String, String> = emptyMap()): Response =
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(status).message("OK")
                .apply { headers.forEach { (k, v) -> addHeader(k, v) } }
                .body(text.toResponseBody("application/json".toMediaType())).build()
        val cookie = "__Secure-linedesk.session_token"
        return when {
            path == "/v1/auth-methods" -> json("""{"password":true,"emailCode":true,"sso":[{"id":"google","label":"Google"}]}""")
            path == "/api/auth/email-otp/send-verification-otp" -> json("""{"success":true}""")
            path == "/api/auth/sign-in/email-otp" || path == "/api/auth/sign-in/email" -> {
                signedIn = true
                json("""{"token":"demo"}""", headers = mapOf("Set-Cookie" to "$cookie=demo; Path=/; Secure; HttpOnly"))
            }
            path == "/api/auth/sign-out" -> {
                signedIn = false
                json("""{"success":true}""", headers = mapOf("Set-Cookie" to "$cookie=; Path=/; Max-Age=0"))
            }
            path == "/api/auth/get-session" ->
                json(if (signedIn) """{"user":{"id":"u_mike","name":"Mike Brennan","email":"mike@brightwater.example"}}""" else "null")
            path == "/api/auth/organization/set-active" -> json("""{"ok":true}""")
            path == "/v1/me" -> if (!signedIn) json("""{"ok":false}""", 401) else json(
                """{"actorId":"u_mike","permissions":${permissions.joinToString(",", "[", "]") { "\"$it\"" }},
                   "workspace":{"id":"ws_brightwater","name":"Brightwater Plumbing & Heating"},
                   "workspaces":[{"id":"ws_brightwater","name":"Brightwater Plumbing & Heating"},{"id":"ws_cascade","name":"Cascade Rooter"}]}""",
            )
            path.startsWith("/v1/shape/") -> {
                if (!signedIn) return json("""{"ok":false}""", 401)
                val table = path.removePrefix("/v1/shape/")
                val headers = mapOf("electric-handle" to "demo-$table", "electric-offset" to "1_0", "electric-up-to-date" to "", "electric-cursor" to "1")
                if (req.url.queryParameter("live") != null) json("""[{"headers":{"control":"up-to-date"}}]""", headers = headers)
                else json(DemoData.messages(table), headers = headers)
            }
            path.startsWith("/v1/actions/") -> {
                actions += path.removePrefix("/v1/actions/") to body
                if (!signedIn) return json("""{"ok":false}""", 401)
                refuseActions?.let { return json("""{"ok":false,"error":"Not allowed"}""", it) }
                if (path.endsWith("/call.listen") || path.endsWith("/call.takeOver")) {
                    liveRefusal?.let { return json("""{"ok":false,"error":"$it"}""", 409) }
                    return json("""{"ok":true,"data":{"url":"wss://livekit.demo.linedesk.test","token":"demo-token"}}""")
                }
                json("""{"ok":true,"data":null}""")
            }
            else -> json("""{"ok":false,"error":"not found"}""", 404)
        }
    }
}
