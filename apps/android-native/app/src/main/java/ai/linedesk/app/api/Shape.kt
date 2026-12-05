package ai.linedesk.app.api

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement

/**
 * One table through read sync (`GET /v1/shape/<table>`, Electric's HTTP protocol behind the API, workspace-filtered by
 * the server). The first read loads the whole table; later reads ask only for what changed since the offset it got, so
 * a poll is cheap. Electric's "must refetch" (409, or the control message) loads the table again.
 */
class ShapeStream(val table: String) {
    /** The rows by Electric's key. */
    private val byKey = HashMap<String, Row>()
    val rows: Map<String, Row> get() = byKey
    private var handle: String? = null
    private var offset = "-1"
    private var cursor: String? = null

    fun reset() {
        byKey.clear()
        handle = null
        offset = "-1"
        cursor = null
    }

    /**
     * Reads until up to date. True when a row was added, changed or removed. [live]: once up to date, the server holds
     * the request until something changes (or about 20 seconds pass), as the web app follows its live tables.
     */
    suspend fun sync(api: ApiClient, workspace: String, live: Boolean = false): Boolean {
        var changed = false
        repeat(200) {
            val query = mutableListOf("offset" to offset, "workspace" to workspace)
            handle?.let { query += "handle" to it }
            val waiting = live && handle != null && offset != "-1"
            if (waiting) {
                query += "live" to "true"
                cursor?.let { query += "cursor" to it }
            }
            val answer = api.send("GET", "/v1/shape/$table", query)
            if (answer.status == 409) {
                reset()
                changed = true
                return@repeat
            }
            if (!answer.ok) throw api.refusal(answer)
            answer.header("electric-handle")?.let { handle = it }
            answer.header("electric-offset")?.let { offset = it }
            answer.header("electric-cursor")?.let { cursor = it }
            var upToDate = answer.header("electric-up-to-date") != null || answer.status == 204
            val messages = (answer.json() as? JsonArray) ?: JsonArray(emptyList())
            for (message in messages) {
                when (apply(message)) {
                    Applied.Changed -> changed = true
                    Applied.UpToDate -> upToDate = true
                    Applied.Refetch -> {
                        reset()
                        changed = true
                    }
                    Applied.None -> Unit
                }
            }
            if (upToDate || waiting) return changed
        }
        return changed
    }

    enum class Applied { None, Changed, UpToDate, Refetch }

    fun apply(message: JsonElement): Applied {
        val headers = message["headers"]
        headers["control"].str()?.let {
            return when (it) {
                "up-to-date" -> Applied.UpToDate
                "must-refetch" -> Applied.Refetch
                else -> Applied.None
            }
        }
        val key = message["key"].str() ?: return Applied.None
        val value: Row = message["value"].obj() ?: emptyMap()
        when (headers["operation"].str()) {
            "insert" -> byKey[key] = value
            "update" -> byKey[key] = byKey[key].orEmpty() + value
            "delete" -> byKey.remove(key)
            else -> return Applied.None
        }
        return Applied.Changed
    }
}
