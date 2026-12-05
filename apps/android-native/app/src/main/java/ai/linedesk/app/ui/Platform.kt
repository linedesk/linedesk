package ai.linedesk.app.ui

import androidx.compose.runtime.staticCompositionLocalOf

/** What the screens ask of the phone: the dialer, the browser, the notification permission. A stub in tests. */
interface Platform {
    /** Opens the phone's dialer for a number (`tel:`). */
    fun dial(number: String)

    /** Opens a page outside the app (Custom Tabs). */
    fun openOutside(url: String)

    /** Asks for the notification permission (Android 13 and later); the answer comes back to [done]. */
    fun askNotifications(done: (Boolean) -> Unit)

    /** Asks for the microphone (Take over on a live call); the answer comes back to [done]. */
    fun askMicrophone(done: (Boolean) -> Unit)

    /** Starts a provider sign-in in Custom Tabs (the hand-back comes back as an app link). */
    fun startProviderSignIn(provider: String)

    val appVersion: String
}

object NoPlatform : Platform {
    override fun dial(number: String) = Unit
    override fun openOutside(url: String) = Unit
    override fun askNotifications(done: (Boolean) -> Unit) = done(false)
    override fun askMicrophone(done: (Boolean) -> Unit) = done(false)
    override fun startProviderSignIn(provider: String) = Unit
    override val appVersion = ""
}

val LocalPlatform = staticCompositionLocalOf<Platform> { NoPlatform }
