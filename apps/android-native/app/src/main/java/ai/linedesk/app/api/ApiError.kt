package ai.linedesk.app.api

/** What went wrong with a request. The screen says it in the reader's words (ui/Words.kt). */
sealed class ApiError(message: String? = null) : Exception(message) {
    /** The session is gone (signed out elsewhere, expired, revoked): back to sign-in. */
    data object SignedOut : ApiError()

    /** No connection, or the server could not be reached. */
    data object Offline : ApiError()

    /** The server refused, with its own words (an action's error) or a known code. */
    data class Refused(val words: String?, val code: String? = null, val status: Int = 0) : ApiError(words)
}
