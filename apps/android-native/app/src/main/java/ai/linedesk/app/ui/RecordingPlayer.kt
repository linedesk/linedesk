package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.model.Call
import ai.linedesk.app.model.Format
import ai.linedesk.app.store.Store
import androidx.annotation.OptIn
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import kotlinx.coroutines.delay
import java.text.NumberFormat

private val rates = listOf(1f, 1.5f, 2f, 0.75f)

/**
 * The call's recording (`GET /v1/calls/<id>/recording?through=1`: the bytes come through the API itself, so the session
 * never follows a redirect to the storage bucket; security review of the iPhone app, point 3). Play and pause, where
 * it is, and the speed. The player is made on the first tap only.
 */
@OptIn(UnstableApi::class)
@Composable
fun RecordingPlayer(call: Call, store: Store) {
    val context = LocalContext.current
    var player by remember(call.id) { mutableStateOf<ExoPlayer?>(null) }
    var playing by remember(call.id) { mutableStateOf(false) }
    var position by remember(call.id) { mutableFloatStateOf(0f) }
    var length by remember(call.id) { mutableFloatStateOf((call.durationSec ?: 0).toFloat()) }
    var rate by remember(call.id) { mutableFloatStateOf(1f) }

    DisposableEffect(call.id) { onDispose { player?.release() } }
    LaunchedEffect(player, playing) {
        while (playing) {
            player?.let { p ->
                position = p.currentPosition / 1000f
                if (p.duration > 0) length = p.duration / 1000f
            }
            delay(250)
        }
    }

    fun load(): ExoPlayer {
        val api = store.api
        val url = api.url("/v1/calls/${call.id}/recording", listOf("through" to "1"))
        val headers = buildMap {
            api.cookieHeader(url).takeIf { it.isNotEmpty() }?.let { put("Cookie", it) }
            api.workspaceId?.let { put("x-workspace-id", it) }
        }
        val source = OkHttpDataSource.Factory(api.http).setDefaultRequestProperties(headers)
        return ExoPlayer.Builder(context).setMediaSourceFactory(DefaultMediaSourceFactory(source)).build().apply {
            setMediaItem(MediaItem.fromUri(url.toString()))
            addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(state: Int) {
                    if (state == Player.STATE_ENDED) {
                        playing = false
                        seekTo(0)
                        pause()
                    }
                }
            })
            prepare()
        }
    }

    val playWords = stringResource(if (playing) R.string.call_recording_pause else R.string.call_recording_play)
    Row(verticalAlignment = Alignment.CenterVertically) {
        FilledIconButton(
            onClick = {
                val p = player ?: load().also { player = it }
                if (playing) p.pause() else {
                    p.playbackParameters = PlaybackParameters(rate)
                    p.play()
                }
                playing = !playing
            },
            modifier = Modifier.size(48.dp).semantics { contentDescription = playWords },
        ) { Icon(if (playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, null) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Waveform(if (length > 0) position / length else 0f, Modifier.fillMaxWidth().height(28.dp))
            Row {
                Text(Format.duration(position.toInt()), style = MaterialTheme.typography.labelSmall)
                Spacer(Modifier.weight(1f))
                Text(Format.duration(length.toInt()), style = MaterialTheme.typography.labelSmall)
            }
        }
        val speedWords = stringResource(R.string.call_recording_speed)
        TextButton(
            onClick = {
                rate = rates[(rates.indexOf(rate) + 1) % rates.size]
                player?.playbackParameters = PlaybackParameters(rate)
            },
            modifier = Modifier.semantics { contentDescription = speedWords },
        ) { Text(stringResource(R.string.call_recording_rate, NumberFormat.getInstance().format(rate))) }
    }
}
