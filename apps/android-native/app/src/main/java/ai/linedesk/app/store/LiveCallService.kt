package ai.linedesk.app.store

import ai.linedesk.app.MainActivity
import ai.linedesk.app.R
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps a live call's audio going with the screen off or another app in front: a foreground service with an ongoing
 * notification while [LiveCall] listens (media playback) or talks (microphone). A tap opens the app.
 */
class LiveCallService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val talking = intent?.getBooleanExtra(EXTRA_TALKING, false) ?: false
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.live_channel), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(if (talking) R.string.live_talking else R.string.live_listening_short))
            .setContentIntent(open)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .build()
        val type = if (talking) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        runCatching { ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type) }
            .onFailure { stopSelf() }
        return START_NOT_STICKY
    }

    companion object {
        private const val CHANNEL = "live-call"
        private const val NOTIFICATION_ID = 7
        private const val EXTRA_TALKING = "talking"

        /** Follows [LiveCall]: on while it listens or talks, off when it is idle. */
        fun follow(context: Context, state: LiveState) {
            val intent = Intent(context, LiveCallService::class.java)
            when (state.phase) {
                LivePhase.Idle -> context.stopService(intent)
                LivePhase.Joining -> Unit
                else -> runCatching {
                    // Microphone type only once it may be used (handing off and talking: the permission is given).
                    intent.putExtra(EXTRA_TALKING, state.phase == LivePhase.Talking || state.phase == LivePhase.HandingOff)
                    ContextCompat.startForegroundService(context, intent)
                }
            }
        }
    }
}
