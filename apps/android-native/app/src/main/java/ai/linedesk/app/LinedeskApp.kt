package ai.linedesk.app

import ai.linedesk.app.api.ApiClient
import ai.linedesk.app.api.Auth
import ai.linedesk.app.api.KeystoreVault
import ai.linedesk.app.store.FileOutbox
import ai.linedesk.app.store.Push
import ai.linedesk.app.store.LiveCallService
import ai.linedesk.app.store.LiveKitRooms
import ai.linedesk.app.store.Store
import ai.linedesk.app.ui.WebData
import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File

/** The one [Store] of the app, made at start; the server is the one chosen at sign-in (a self-hoster's) or Linedesk Cloud. */
class LinedeskApp : Application() {
    lateinit var store: Store
        private set
    lateinit var push: Push
        private set
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    override fun onCreate() {
        super.onCreate()
        val vault = KeystoreVault(this)
        val prefs = getSharedPreferences("linedesk.app", MODE_PRIVATE)
        val server = prefs.getString(SERVER_KEY, null) ?: BuildConfig.SERVER_URL
        val api = ApiClient(server, vault)
        push = Push(this)
        // The in-app web view starts without cookies; its data goes when a session ends (security review M2).
        WebData.clearCookies()
        store = Store(
            api, Auth(api, vault, appHost), vault, FileOutbox(File(filesDir, "outbox.json")), scope, push,
            onSessionEnd = { scope.launch(Dispatchers.Main) { WebData.clearAll(this@LinedeskApp) } },
            liveRooms = LiveKitRooms(this),
            onLive = { LiveCallService.follow(this, it) },
        )
        scope.launch { store.start() }
    }

    /** The server's host the app's links are verified for. */
    val appHost: String get() = java.net.URI(BuildConfig.SERVER_URL).host

    fun useServer(url: String) {
        if (url.trimEnd('/') != store.api.origin) store.serverChanged()
        store.api.useServer(url)
        getSharedPreferences("linedesk.app", MODE_PRIVATE).edit().putString(SERVER_KEY, url).apply()
    }

    fun onNewPushToken() {
        scope.launch { push.registerAgain(store.api) }
    }

    companion object {
        const val SERVER_KEY = "server"
    }
}
