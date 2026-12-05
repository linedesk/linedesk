package ai.linedesk.app.store

import android.content.Context
import io.livekit.android.LiveKit
import io.livekit.android.room.Room

/** The LiveKit Android SDK behind [LiveRoom]: the only file that knows it. Remote audio plays as soon as it arrives. */
class LiveKitRooms(private val context: Context) : LiveRooms {
    override fun create(): LiveRoom = LiveKitRoom(LiveKit.create(context.applicationContext))
}

private class LiveKitRoom(private val room: Room) : LiveRoom {
    override suspend fun connect(url: String, token: String) {
        room.connect(url, token)
    }

    override suspend fun setMicrophone(on: Boolean) {
        room.localParticipant.setMicrophoneEnabled(on)
    }

    override val ownSid: String? get() = room.localParticipant.sid.value

    override val remoteAttributes: List<Map<String, String>>
        get() = room.remoteParticipants.values.map { it.attributes }

    override val connected: Boolean get() = room.state != Room.State.DISCONNECTED

    override fun disconnect() {
        room.disconnect()
        room.release()
    }
}
