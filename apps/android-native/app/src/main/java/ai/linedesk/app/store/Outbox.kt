package ai.linedesk.app.store

import ai.linedesk.app.api.arr
import ai.linedesk.app.api.json
import ai.linedesk.app.api.obj
import ai.linedesk.app.api.str
import ai.linedesk.app.api.get
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.File

/**
 * A write made here that the server has not confirmed yet. [key] is its Idempotency-Key: sent again after a lost
 * connection, the server counts it once.
 */
data class OutboxEntry(val key: String, val workspaceId: String, val action: String, val input: JsonObject) {
    val callId: String? get() = input["callId"].str()
    val contactId: String? get() = input["contactId"].str()

    fun toJson() = JsonObject(
        mapOf("key" to JsonPrimitive(key), "workspaceId" to JsonPrimitive(workspaceId), "action" to JsonPrimitive(action), "input" to input),
    )

    companion object {
        fun from(e: kotlinx.serialization.json.JsonElement): OutboxEntry? = OutboxEntry(
            key = e["key"].str() ?: return null,
            workspaceId = e["workspaceId"].str() ?: return null,
            action = e["action"].str() ?: return null,
            input = e["input"].obj() ?: return null,
        )
    }
}

/**
 * The writes waiting for a connection, in order, kept across restarts of the app (a small file in the app's private
 * storage; it holds call ids and reminder times, no secrets). The web app's IndexedDB outbox does the same (packages/sync).
 */
interface Outbox {
    fun load(): List<OutboxEntry>
    fun save(entries: List<OutboxEntry>)
}

class FileOutbox(private val file: File) : Outbox {
    override fun load(): List<OutboxEntry> = runCatching {
        json.parseToJsonElement(file.readText()).arr().orEmpty().mapNotNull(OutboxEntry::from)
    }.getOrDefault(emptyList())

    override fun save(entries: List<OutboxEntry>) {
        if (entries.isEmpty()) {
            file.delete()
            return
        }
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(JsonArray(entries.map { it.toJson() }).toString())
        tmp.renameTo(file)
    }
}

class MemoryOutbox : Outbox {
    var entries: List<OutboxEntry> = emptyList()
    override fun load() = entries
    override fun save(entries: List<OutboxEntry>) {
        this.entries = entries
    }
}
