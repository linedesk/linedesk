package ai.linedesk.app.api

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Cookie
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** One answer: status, the headers the app reads, and the body. */
class Answer(val status: Int, val headers: Map<String, String>, val body: String) {
    val ok get() = status in 200..299
    fun header(name: String) = headers[name.lowercase()]
    fun json(): JsonElement? = if (body.isBlank()) null else runCatching { json.parseToJsonElement(body) }.getOrNull()
}

/**
 * The Linedesk API as the web app uses it: the session cookie Better Auth sets, the workspace of every request in
 * `x-workspace-id`, reads through `GET /v1/shape/<table>` and other GET routes, writes only through
 * `POST /v1/actions/<name>` (core rule 1). Cookie-signed writes carry the server's own origin and JSON, as the
 * server's CSRF check asks (apps/api/src/csrf.ts). The cookies live in the [Vault], never in OkHttp's own store.
 */
class ApiClient(base: String, private val vault: Vault, http: OkHttpClient? = null) {
    @Volatile var base: HttpUrl = base.toHttpUrl()
        private set

    /** Another server (a self-hoster's): the session of the old one is dropped first, never sent to the new one. */
    fun useServer(url: String) {
        val next = url.toHttpUrl()
        if (next.host != base.host || next.port != base.port || next.scheme != base.scheme) forgetSession()
        base = next
    }

    /** The workspace the app shows; sent with every /v1 request. */
    @Volatile var workspaceId: String? = null

    // No redirects are followed: a redirect to another host must never carry the session cookie. No HTTP cache either
    // (OkHttp keeps none unless one is set): answers hold a workspace's data.
    val http: OkHttpClient = http ?: OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        // Electric's long poll holds a request about 20 seconds.
        .readTimeout(60, TimeUnit.SECONDS)
        .connectTimeout(20, TimeUnit.SECONDS)
        .build()

    /**
     * The session cookies and the origin (scheme, host and port) that set them: they go only to that origin
     * (`cookieOrigin`), and a cookie marked Secure never goes over plain http.
     */
    private var cookieJar: Map<String, String>
    private var secureNames: Set<String>
    private var cookieOrigin: String?

    init {
        val stored = runCatching { json.parseToJsonElement(vault[COOKIES] ?: "{}") as JsonObject }.getOrNull()
        cookieOrigin = stored["origin"].str()
        cookieJar = stored["values"].obj()?.mapValues { it.value.str() ?: "" } ?: emptyMap()
        secureNames = stored["secure"].arr()?.mapNotNull { it.str() }?.toSet() ?: emptySet()
        if (cookieOrigin != originOf(this.base)) {
            cookieJar = emptyMap()
            secureNames = emptySet()
            cookieOrigin = null
        }
    }

    /** The cookies for a request to [url]: only to the origin that set them; Secure ones only over https. */
    fun cookieHeader(url: HttpUrl): String = synchronized(this) {
        if (originOf(url) != cookieOrigin) return ""
        cookieJar.entries.filter { url.isHttps || it.key !in secureNames }
            .sortedBy { it.key }.joinToString("; ") { "${it.key}=${it.value}" }
    }

    /** A session cookie is kept (it may still have expired on the server: the first request tells). */
    val hasSession: Boolean get() = synchronized(this) { cookieJar.keys.any { it.endsWith("session_token") } }

    /** The cookies, for the recording player and the in-app web view (deeper settings), so they come signed in. */
    val cookies: Map<String, String> get() = synchronized(this) { if (cookieOrigin == originOf(base)) cookieJar else emptyMap() }

    /** The session as it is now, so a sign-out the server did not hear yet can be sent later ([sendWithSession]). */
    fun session(): PendingSession? {
        val cookie = cookieHeader(base)
        return if (cookie.isEmpty()) null else PendingSession(origin, cookie, workspaceId)
    }

    /**
     * A POST with an earlier session (a sign-out that waited for a connection), to the origin that session belongs to.
     * Returns the status; nothing it answers is kept.
     */
    suspend fun sendWithSession(session: PendingSession, path: String, body: JsonObject): Int {
        val target = (session.origin + path).toHttpUrl()
        val request = Request.Builder().url(target)
            .header("Accept", "application/json")
            .header("Origin", session.origin)
            .header("Cookie", session.cookie)
            .apply { if (path.startsWith("/v1/") && session.workspaceId != null) header("x-workspace-id", session.workspaceId) }
            .post(body.toString().toRequestBody(JSON_TYPE))
            .build()
        return try {
            http.newCall(request).await().use { it.code }
        } catch (e: IOException) {
            throw ApiError.Offline
        }
    }

    val origin: String get() = base.newBuilder().encodedPath("/").build().toString().removeSuffix("/")

    fun url(path: String, query: List<Pair<String, String>> = emptyList()): HttpUrl {
        val b = base.newBuilder().encodedPath(path).query(null).fragment(null)
        query.forEach { (k, v) -> b.addQueryParameter(k, v) }
        return b.build()
    }

    fun forgetSession() {
        synchronized(this) {
            cookieJar = emptyMap()
            secureNames = emptySet()
            cookieOrigin = null
        }
        vault[COOKIES] = null
        workspaceId = null
    }

    /** One request; keeps the cookies the answer sets. Throws [ApiError.SignedOut] on 401, [ApiError.Offline] without a connection. */
    suspend fun send(
        method: String,
        path: String,
        query: List<Pair<String, String>> = emptyList(),
        body: JsonElement? = null,
        headers: Map<String, String> = emptyMap(),
    ): Answer {
        val target = url(path, query)
        val request = Request.Builder().url(target)
            .header("Accept", "application/json")
            .header("Origin", origin)
            .apply {
                val cookie = cookieHeader(target)
                if (cookie.isNotEmpty()) header("Cookie", cookie)
                val ws = workspaceId
                if (path.startsWith("/v1/") && ws != null) header("x-workspace-id", ws)
                headers.forEach { (k, v) -> header(k, v) }
                val payload = body?.toString()?.toRequestBody(JSON_TYPE)
                method(method, payload ?: if (method == "POST") "{}".toRequestBody(JSON_TYPE) else null)
            }
            .build()
        val response = try {
            http.newCall(request).await()
        } catch (e: IOException) {
            throw ApiError.Offline
        }
        val answer = response.use {
            keepCookies(target, it)
            Answer(it.code, it.headers.associate { (k, v) -> k.lowercase() to v }, it.body.string())
        }
        if (answer.status == 401) throw ApiError.SignedOut
        return answer
    }

    /** A GET or POST whose answer is JSON; a 4xx or 5xx becomes [ApiError.Refused] with the server's words. */
    suspend fun getJson(path: String, query: List<Pair<String, String>> = emptyList()): JsonElement {
        val answer = send("GET", path, query)
        if (!answer.ok) throw refusal(answer)
        return answer.json() ?: throw ApiError.Refused(null, status = answer.status)
    }

    /**
     * Runs an action of the registry (`POST /v1/actions/<name>`), the one write path. [key] makes a retry of the same
     * write (the outbox after a lost connection) count once. Returns its result.
     */
    suspend fun action(name: String, input: JsonObject, key: String = UUID.randomUUID().toString()): JsonElement? {
        val answer = send("POST", "/v1/actions/$name", body = input, headers = mapOf("Idempotency-Key" to key))
        val body = answer.json()
        if (!answer.ok || body["ok"].bool() == false) throw refusal(answer)
        return body["data"]
    }

    fun refusal(answer: Answer): ApiError.Refused {
        val body = answer.json()
        return ApiError.Refused(body["error"].str() ?: body["message"].str(), body["code"].str(), answer.status)
    }

    private fun keepCookies(url: HttpUrl, response: Response) {
        val set = Cookie.parseAll(url, response.headers)
        val from = originOf(url)
        if (set.isEmpty() || from != originOf(base)) return
        val (kept, secure) = synchronized(this) {
            val now = System.currentTimeMillis()
            if (cookieOrigin != from) {
                cookieJar = emptyMap()
                secureNames = emptySet()
            }
            cookieOrigin = from
            val jar = cookieJar.toMutableMap()
            val sec = secureNames.toMutableSet()
            for (c in set) {
                if (c.expiresAt <= now || c.value.isEmpty()) {
                    jar.remove(c.name)
                    sec.remove(c.name)
                } else {
                    jar[c.name] = c.value
                    if (c.secure) sec.add(c.name) else sec.remove(c.name)
                }
            }
            cookieJar = jar
            secureNames = sec
            jar.toMap() to sec.toSet()
        }
        vault[COOKIES] = JsonObject(
            mapOf(
                "origin" to JsonPrimitive(from),
                "values" to JsonObject(kept.mapValues { JsonPrimitive(it.value) }),
                "secure" to JsonArray(secure.sorted().map { JsonPrimitive(it) }),
            ),
        ).toString()
    }

    private companion object {
        const val COOKIES = "cookies"

        /** scheme://host:port, the unit cookies are bound to here. */
        fun originOf(url: HttpUrl) = "${url.scheme}://${url.host}:${url.port}"
        val JSON_TYPE = "application/json".toMediaType()
    }
}

/** A session kept for a sign-out the server has not heard yet: its origin, Cookie header and workspace. */
data class PendingSession(val origin: String, val cookie: String, val workspaceId: String?)

/** An OkHttp call as a coroutine: cancelling the coroutine cancels the request (the long poll). */
suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            if (!cont.isCancelled) cont.resumeWithException(e)
        }

        override fun onResponse(call: Call, response: Response) {
            cont.resume(response) { _, r, _ -> r.close() }
        }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}
