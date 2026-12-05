package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.store.Store
import android.annotation.SuppressLint
import android.net.Uri
import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.launch

/**
 * A page of the web app inside the app (assistant, numbers, team, profile, account deletion), signed in with the app's
 * session and marked as the Linedesk app, so the web app shows nothing to buy (isNativeApp in
 * apps/web/src/native/mobile/platform.ts). Following the security review of the iPhone app (point 2): the session
 * cookie is set HttpOnly, Secure, SameSite=Lax for the server only; only the server's own pages open here, every other
 * link opens outside; no JavaScript interface; the marker only on the server's origin. Its cookies go when it closes.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebScreen(store: Store, path: String, title: String, onClose: () -> Unit) {
    val platform = LocalPlatform.current
    val scope = rememberCoroutineScope()
    val api = store.api
    val origin = api.origin
    val close = {
        // Changes made there (an assistant's name, a new number) come back through read sync.
        scope.launch { store.refresh() }
        onClose()
    }
    BackHandler(onBack = { close() })
    DisposableEffect(Unit) {
        onDispose {
            CookieManager.getInstance().removeAllCookies(null)
            CookieManager.getInstance().flush()
        }
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(title) },
                navigationIcon = { IconButton({ close() }) { Icon(Icons.Outlined.Close, stringResource(R.string.common_close)) } },
            )
        },
    ) { pad ->
        AndroidView(
            modifier = Modifier.padding(pad).fillMaxSize(),
            factory = { context ->
                val cookies = CookieManager.getInstance()
                cookies.removeAllCookies(null)
                val secure = api.base.isHttps
                api.cookies.forEach { (name, value) ->
                    val flags = buildString {
                        append("; Path=/; HttpOnly; SameSite=Lax")
                        if (secure) append("; Secure")
                    }
                    cookies.setCookie(origin, "$name=$value$flags")
                }
                cookies.flush()
                WebView(context).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                        WebViewCompat.addDocumentStartJavaScript(this, MARKER, setOf(origin))
                    }
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            if (sameOrigin(request.url, origin)) return false
                            platform.openOutside(request.url.toString())
                            return true
                        }
                    }
                    loadUrl(origin + path)
                }
            },
        )
    }
}

/** The web app treats this view as the Linedesk app; no native plugins answer, so their calls fail and the page goes on. */
private const val MARKER = "window.CapacitorCustomPlatform = { name: 'android', plugins: {} };"

fun sameOrigin(url: Uri, origin: String): Boolean {
    val o = Uri.parse(origin)
    val port = { u: Uri -> if (u.port == -1) (if (u.scheme == "https") 443 else 80) else u.port }
    return url.scheme == o.scheme && url.host == o.host && port(url) == port(o)
}

/**
 * What the in-app web view keeps between pages (security review M2): its cookies, its storage (local storage,
 * IndexedDB: the web app's local store) and its HTTP cache. Cleared when a session ends or the server changes; the
 * cookies also at every start of the app.
 */
object WebData {
    fun clearCookies() {
        runCatching {
            CookieManager.getInstance().removeAllCookies(null)
            CookieManager.getInstance().flush()
        }
    }

    /** Everything; on the main thread (a WebView is made to empty the cache). */
    fun clearAll(context: Context) {
        clearCookies()
        runCatching { WebStorage.getInstance().deleteAllData() }
        runCatching { WebView(context).apply { clearCache(true) }.destroy() }
    }
}
