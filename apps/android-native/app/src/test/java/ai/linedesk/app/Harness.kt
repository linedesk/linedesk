package ai.linedesk.app

import ai.linedesk.app.api.ApiClient
import ai.linedesk.app.api.Auth
import ai.linedesk.app.api.MemoryVault
import ai.linedesk.app.store.LiveCall
import ai.linedesk.app.store.LiveRoom
import ai.linedesk.app.store.LiveRooms
import ai.linedesk.app.store.MemoryOutbox
import ai.linedesk.app.store.Store
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

const val DEMO_SERVER = "https://demo.linedesk.test"

/** A store against the stub server: memory vault and outbox, no long poll. */
class Harness(
    val server: StubServer = StubServer(),
    val outbox: MemoryOutbox = MemoryOutbox(),
    val rooms: FakeRooms = FakeRooms(),
) {
    val vault = MemoryVault()
    val api = ApiClient(DEMO_SERVER, vault, server.client)
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    val store = Store(api, Auth(api, vault, "demo.linedesk.test"), vault, outbox, scope, follow = false, liveRooms = rooms)

    /** Signs in as Mike Brennan and reads every table. */
    suspend fun signedIn(): Store {
        store.auth.sendCode("mike@brightwater.example")
        store.auth.signInWithCode("mike@brightwater.example", "123456")
        store.start()
        store.refresh()
        return store
    }
}

/** LiveKit rooms without LiveKit: the assistant answers the hand-off with [handOff] ("ready", "refused" or nothing). */
class FakeRooms(var handOff: String? = "ready") : LiveRooms {
    val made = mutableListOf<FakeRoom>()
    override fun create(): LiveRoom = FakeRoom(handOff).also { made += it }
}

class FakeRoom(private val handOff: String?) : LiveRoom {
    var url: String? = null
    var microphone = false
    override var connected = false
    override val ownSid = "PA_mike"
    override val remoteAttributes: List<Map<String, String>>
        get() = listOf(handOff?.let { mapOf(LiveCall.HAND_OFF_ATTRIBUTE to "$ownSid:$it") } ?: emptyMap())

    override suspend fun connect(url: String, token: String) {
        this.url = url
        connected = true
    }

    override suspend fun setMicrophone(on: Boolean) {
        microphone = on
    }

    override fun disconnect() {
        connected = false
    }
}
