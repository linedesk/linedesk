package ai.linedesk.app.api

import android.net.Uri
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom

/** What `GET /v1/auth-methods` says this server offers (apps/api/src/auth-types.ts). */
data class AuthMethods(val password: Boolean, val emailCode: Boolean, val sso: List<Provider>) {
    data class Provider(val id: String, val label: String)
}

/** Who is signed in (`GET /api/auth/get-session`). */
data class SessionUser(val id: String, val name: String, val email: String)

/**
 * Sign-in through the server's own endpoints, as the web app signs in: an email code or a password (Better Auth), or a
 * provider (Google, Apple, Microsoft, GitHub, single sign-on) in the system browser (Custom Tabs) with the app sign-in
 * hand-back (apps/api/src/app-sign-in.ts): a one-use code that comes back on the server's own https address, a verified
 * app link only this app receives, redeemed with the PKCE verifier only this app knows. Each sets the session cookie.
 */
class Auth(private val api: ApiClient, private val vault: Vault, private val appHost: String) {
    suspend fun methods(): AuthMethods {
        val body = api.getJson("/v1/auth-methods")
        return AuthMethods(
            password = body["password"].bool() ?: false,
            emailCode = body["emailCode"].bool() ?: false,
            sso = body["sso"].arr().orEmpty().mapNotNull { p ->
                val id = p["id"].str() ?: return@mapNotNull null
                AuthMethods.Provider(id, p["label"].str() ?: id)
            },
        )
    }

    /**
     * Provider sign-ins only on the server the app's links are verified for: the hand-back comes on its https address,
     * and a self-hosted server's address would not open this app (security review of the iPhone app, point 6).
     */
    val providersWork: Boolean get() = api.base.isHttps && api.base.host == appHost

    suspend fun sendCode(email: String) =
        authPost("/api/auth/email-otp/send-verification-otp", jsonOf("email" to email, "type" to "sign-in"))

    suspend fun signInWithCode(email: String, code: String) =
        authPost("/api/auth/sign-in/email-otp", jsonOf("email" to email, "otp" to code))

    suspend fun signInWithPassword(email: String, password: String) =
        authPost("/api/auth/sign-in/email", jsonOf("email" to email, "password" to password))

    /** Step 1 of a provider sign-in: the page to open in the system browser. The verifier stays in the vault. */
    fun providerStart(provider: String): Uri {
        if (!providersWork) throw ApiError.Refused(null, "APP_SIGN_IN_REFUSED")
        val verifier = Pkce.verifier()
        vault[VERIFIER] = verifier
        return Uri.parse(api.url("/app-sign-in", listOf("provider" to provider, "challenge" to Pkce.challenge(verifier))).toString())
    }

    /** Whether a link that opened the app is the hand-back of a sign-in this app started. */
    fun isHandBack(link: Uri): Boolean =
        link.scheme == "https" && link.host == api.base.host && link.path == BACK_PATH && vault[VERIFIER] != null

    /** Step 3: redeems the code of the hand-back with the verifier. */
    suspend fun providerFinish(link: Uri) {
        val verifier = vault[VERIFIER] ?: throw ApiError.Refused(null, "cancelled")
        vault[VERIFIER] = null
        val code = link.getQueryParameter("code")
        if (code == null || !Pkce.isToken(code)) {
            throw ApiError.Refused(null, link.getQueryParameter("error") ?: "APP_SIGN_IN_REFUSED")
        }
        authPost("/api/auth/app-sign-in/redeem", jsonOf("code" to code, "verifier" to verifier))
    }

    suspend fun currentUser(): SessionUser? {
        val answer = api.send("GET", "/api/auth/get-session")
        if (!answer.ok) throw api.refusal(answer)
        val user = answer.json()["user"] ?: return null
        return SessionUser(user["id"].str() ?: return null, user["name"].str() ?: "", user["email"].str() ?: "")
    }

    suspend fun signOut() {
        runCatching { api.send("POST", "/api/auth/sign-out", body = jsonOf()) }
        api.forgetSession()
    }

    suspend fun setActiveWorkspace(id: String) = authPost("/api/auth/organization/set-active", jsonOf("organizationId" to id))

    /** A Better Auth endpoint: its errors come as `{ code, message }`; the screen says known codes in its own words. */
    private suspend fun authPost(path: String, body: kotlinx.serialization.json.JsonObject) {
        val answer = api.send("POST", path, body = body)
        if (!answer.ok) throw ApiError.Refused(null, answer.json()["code"].str(), answer.status)
    }

    companion object {
        const val BACK_PATH = "/app-sign-in/back"
        private const val VERIFIER = "signInVerifier"
    }
}

/** PKCE (RFC 7636, S256), as apps/web/src/native/sign-in/appSignIn.ts: 32 random bytes in base64url. */
object Pkce {
    private val random = SecureRandom()

    fun verifier(): String = base64url(ByteArray(32).also(random::nextBytes))

    fun challenge(verifier: String): String = base64url(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))

    fun base64url(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    /** A code, verifier or challenge: 43 characters of base64url. */
    fun isToken(s: String) = Regex("^[A-Za-z0-9_-]{43}$").matches(s)
}
