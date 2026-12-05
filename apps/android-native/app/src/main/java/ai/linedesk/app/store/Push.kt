package ai.linedesk.app.store

import ai.linedesk.app.LinedeskApp
import ai.linedesk.app.MainActivity
import ai.linedesk.app.R
import ai.linedesk.app.api.ApiClient
import ai.linedesk.app.api.jsonOf
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * Push notifications for new calls (FCM; apps/api/src/native-push.ts sends them on the "calls-v2" channel). The phone's
 * token is registered with the `push.registerDevice` action, as the Capacitor app does (apps/web/src/native/mobile/
 * push.ts); a tap opens its call (`callId` in the data). Without Firebase's google-services.json in the build, push is
 * off and the switch says so.
 */
class Push(private val context: Context) : PushBridge {
    private val prefs = context.getSharedPreferences("linedesk.push", Context.MODE_PRIVATE)

    /** The token this phone registered last: its endpoint on the server is `fcm:<token>`. */
    var token: String?
        get() = prefs.getString("token", null)
        private set(value) = prefs.edit().putString("token", value).apply()

    val available: Boolean get() = FirebaseApp.getApps(context).isNotEmpty()

    val allowed: Boolean
        get() = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    val on: Boolean get() = available && allowed && token != null

    /** The "Calls" channel: urgent calls make a sound and show on top; on the lock screen without who called or why. */
    fun makeChannel() {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL, context.getString(R.string.push_channel), NotificationManager.IMPORTANCE_HIGH)
        channel.lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
        manager.createNotificationChannel(channel)
        manager.deleteNotificationChannel(OLD_CHANNEL)
    }

    /** After the person allowed notifications: gets the token from Google and registers it. */
    suspend fun enable(api: ApiClient) {
        makeChannel()
        val token = fetchToken() ?: throw ai.linedesk.app.api.ApiError.Offline
        api.action("push.registerDevice", jsonOf("platform" to "android", "token" to token))
        this.token = token
    }

    /** At a start or after a workspace switch: registers again when it was on and the phone allows it (never asks). */
    override suspend fun registerAgain(api: ApiClient) {
        if (token == null || !available || !allowed) return
        makeChannel()
        val token = fetchToken() ?: return
        runCatching { api.action("push.registerDevice", jsonOf("platform" to "android", "token" to token)) }
            .onSuccess { this.token = token }
    }

    /** Turned off here: no more pushes for this workspace on this phone. */
    suspend fun disable(api: ApiClient) {
        val token = token ?: return
        api.action("push.unsubscribe", jsonOf("endpoint" to "fcm:$token"))
        this.token = null
    }

    /**
     * At sign-out: the phone's FCM token is deleted at Google (so no push reaches it any more, even before the server
     * hears of the sign-out) and forgotten here. Returns the token the server knows, for its `push.unsubscribe`.
     */
    override fun release(always: Boolean): String? {
        val old = token
        token = null
        if (available && (always || old != null)) runCatching { FirebaseMessaging.getInstance().deleteToken() }
        return old
    }

    private suspend fun fetchToken(): String? {
        if (!available) return null
        return suspendCancellableCoroutine { cont ->
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                cont.resume(if (task.isSuccessful) task.result else null)
            }
        }
    }

    companion object {
        /** packages/actions ANDROID_CALLS_CHANNEL and ANDROID_OLD_CALLS_CHANNEL. */
        const val CHANNEL = "calls-v2"
        const val OLD_CHANNEL = "calls"
        const val EXTRA_CALL = "callId"
    }
}

/**
 * Messages from FCM. In the background Android shows the notification itself (its tap opens MainActivity with
 * `callId` in the extras); with the app open it comes here and is shown the same way.
 */
class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val n = message.notification ?: return
        val callId = message.data["callId"]
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return
        val open = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
            callId?.let { putExtra(Push.EXTRA_CALL, it) }
        }
        val tap = PendingIntent.getActivity(this, callId.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = NotificationCompat.Builder(this, Push.CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(n.title)
            .setContentText(n.body)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(tap)
            .build()
        runCatching { NotificationManagerCompat.from(this).notify(callId ?: "call", 0, notification) }
    }

    /** A new token: registered again with the server when push is on. */
    override fun onNewToken(token: String) {
        val app = application as? LinedeskApp ?: return
        app.onNewPushToken()
    }
}
