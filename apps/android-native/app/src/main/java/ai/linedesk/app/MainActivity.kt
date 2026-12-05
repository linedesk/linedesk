package ai.linedesk.app

import ai.linedesk.app.api.ApiError
import ai.linedesk.app.store.Push
import ai.linedesk.app.ui.LinedeskRoot
import ai.linedesk.app.ui.LocalPlatform
import ai.linedesk.app.ui.Platform
import ai.linedesk.app.ui.PushSwitch
import android.Manifest
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * The one activity. Links to the server (app links) come here: the provider sign-in's hand-back
 * (`/app-sign-in/back`) and the start page with `#call/<id>`; a tapped notification brings its `callId`.
 */
class MainActivity : ComponentActivity(), Platform {
    private val app get() = application as LinedeskApp
    private var permissionAnswer: ((Boolean) -> Unit)? = null
    private val askPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        permissionAnswer?.invoke(granted)
        permissionAnswer = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            CompositionLocalProvider(LocalPlatform provides this) {
                LinedeskRoot(app.store, pushSwitch, onUseServer = app::useServer)
            }
        }
        handle(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        intent ?: return
        intent.getStringExtra(Push.EXTRA_CALL)?.let { app.store.openCall(it) }
        val link = intent.data ?: return
        val store = app.store
        if (store.auth.isHandBack(link)) {
            app.scope.launch {
                try {
                    store.auth.providerFinish(link)
                    store.start()
                } catch (e: ApiError) {
                    store.note(e)
                }
            }
            return
        }
        // https://<server>/#call/<id>
        val fragment = link.fragment ?: return
        if (link.host == store.api.base.host && fragment.startsWith("call/")) {
            fragment.removePrefix("call/").takeIf { it.isNotBlank() }?.let(store::openCall)
        }
    }

    // Platform

    override fun dial(number: String) {
        val clean = number.filter { it.isDigit() || it == '+' }
        runCatching { startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$clean"))) }
    }

    override fun openOutside(url: String) {
        val uri = Uri.parse(url)
        if (uri.scheme != "https" && uri.scheme != "http" && uri.scheme != "mailto" && uri.scheme != "tel") return
        try {
            if (uri.scheme!!.startsWith("http")) CustomTabsIntent.Builder().build().launchUrl(this, uri)
            else startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
        }
    }

    override fun startProviderSignIn(provider: String) {
        CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, Uri.parse(provider))
    }

    override fun askNotifications(done: (Boolean) -> Unit) {
        if (Build.VERSION.SDK_INT < 33) return done(NotificationManagerCompat.from(this).areNotificationsEnabled())
        permissionAnswer = done
        askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    override fun askMicrophone(done: (Boolean) -> Unit) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return done(true)
        permissionAnswer = done
        askPermission.launch(Manifest.permission.RECORD_AUDIO)
    }

    override val appVersion: String get() = BuildConfig.VERSION_NAME

    private val pushSwitch = object : PushSwitch {
        override val available get() = app.push.available
        override val on get() = app.push.on
        override val denied get() = !NotificationManagerCompat.from(this@MainActivity).areNotificationsEnabled() && app.push.token == null && askedBefore
        override suspend fun set(on: Boolean) {
            if (!on) return app.push.disable(app.store.api)
            val granted = suspendCancellableCoroutine { cont -> askNotifications { cont.resume(it) } }
            askedBefore = true
            if (granted) app.push.enable(app.store.api)
        }
    }

    private var askedBefore: Boolean
        get() = getSharedPreferences("linedesk.push", MODE_PRIVATE).getBoolean("asked", false)
        set(v) = getSharedPreferences("linedesk.push", MODE_PRIVATE).edit().putBoolean("asked", v).apply()
}
