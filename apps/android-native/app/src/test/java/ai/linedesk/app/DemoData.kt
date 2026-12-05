package ai.linedesk.app

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/**
 * The demo business as read sync sends its rows (every value as text, JSON columns as JSON text): Brightwater Plumbing
 * & Heating, Portland; assistant Maya; owner Mike Brennan. Demo data only.
 */
object DemoData {
    /** The time the rows are made at (to the minute): "4 minutes ago" stays today on any day the tests run. */
    val now: Instant = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MINUTES)

    private val pg = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC)
    private fun ago(minutes: Double): String = pg.format(now.minusSeconds((minutes * 60).toLong())) + "+00"

    private data class C(
        val id: String,
        val contact: String?,
        val from: String,
        val minutesAgo: Double,
        val seconds: Int,
        val outcome: String?,
        val title: String?,
        val summary: String? = null,
        val next: String? = null,
        val urgent: Boolean = false,
        val unread: Boolean = false,
        val live: Boolean = false,
        val done: Boolean = false,
        val recording: Boolean = true,
    )

    private val calls = listOf(
        C("call_live", null, "+19715550168", 0.6, 0, null, null, live = true, recording = false),
        C(
            "call_sarah", "c_sarah", "+15035550143", 1.0, 168, "callback", "Burst pipe in the basement",
            "A pipe burst in Sarah's basement and water is coming through the ceiling. She shut off the main valve. Maya flagged it urgent and said Mike will call back within 15 minutes.",
            "Call back now and send a tech today", urgent = true, unread = true,
        ),
        C(
            "call_linda", "c_linda", "+15035550122", 29.0, 65, "message", "Move Thursday's drain cleaning",
            "Linda called three times this morning. She wants Thursday's drain cleaning moved to an earlier day and asked to talk to Mike himself.",
            "Call back, she asked for Mike", unread = true,
        ),
        C("call_linda2", "c_linda", "+15035550122", 55.0, 40, "message", "Drain cleaning question", "Linda asked when the tech arrives on Thursday."),
        C("call_linda3", "c_linda", "+15035550122", 61.0, 20, "hangup", null, recording = false),
        C(
            "call_priya", "c_priya", "+15035550187", 71.0, 201, "callback", "Quote for a tankless water heater",
            "Priya wants to replace a 15-year-old 50-gallon tank with a tankless unit. She asked for a written quote by email and is free after 4 PM.",
            "Send a quote by email",
        ),
        C("call_tom", null, "+15035550191", 95.0, 4, "hangup", null, recording = false),
        C("call_daniel", "c_daniel", "+19715550127", 1009.0, 122, "booked", "No hot water", "The water heater pilot keeps going out. Maya booked a repair visit and texted a confirmation."),
        C("call_ferguson", "c_ferguson", "+15035550150", 1106.0, 44, "message", "Special-order part arrives Wednesday", "The water heater part for the Okafor job arrives Wednesday at the Clackamas branch.", done = true),
        C("call_marcus", "c_marcus", "+15035550164", 1341.0, 97, "booked", "Yearly boiler service", "Maya booked the yearly boiler service."),
        C("call_ellen", "c_ellen", "+15035550109", 1460.0, 58, "answered", "Open on Saturday?", "Maya gave the Saturday hours (8 AM to noon, emergencies all day)."),
        C("call_spam", null, "+18885550100", 180.0, 22, "spam", "Extended car warranty offer", "A recorded sales call about a car warranty."),
    )

    private val contacts = listOf(
        mapOf("id" to "c_sarah", "name" to "Sarah Whitfield", "phone" to "+15035550143", "address" to "1418 SE Belmont St, Portland, OR", "email" to "sarah.whitfield@example.com"),
        mapOf("id" to "c_linda", "name" to "Linda Park", "phone" to "+15035550122"),
        mapOf("id" to "c_priya", "name" to "Priya Raman", "phone" to "+15035550187"),
        mapOf("id" to "c_daniel", "name" to "Daniel Okafor", "phone" to "+19715550127", "address" to "731 NE Fremont St, Portland, OR"),
        mapOf("id" to "c_ferguson", "name" to "Ferguson Supply", "phone" to "+15035550150", "company" to "Clackamas branch"),
        mapOf("id" to "c_marcus", "name" to "Marcus Lee", "phone" to "+15035550164"),
        mapOf("id" to "c_ellen", "name" to "Ellen Moore", "phone" to "+15035550109", "company" to "Moore Property Management"),
        mapOf("id" to "c_maria", "name" to "Maria Gonzalez", "phone" to "+15035550133"),
    )

    private val transcript = listOf(
        "agent" to "Thanks for calling Brightwater Plumbing & Heating, this is Maya. How can I help?",
        "caller" to "Hi, a pipe just burst in our basement. Water is coming through the ceiling.",
        "agent" to "I'm sorry. Do you know where the main shut-off valve is? Turning it off stops the water.",
        "caller" to "Yes, my husband just turned it off.",
        "agent" to "Good. I've marked this urgent. Mike will call you back within 15 minutes on this number.",
        "caller" to "Thank you. The address is 1418 Southeast Belmont.",
    )

    private fun j(v: Any?): kotlinx.serialization.json.JsonElement = when (v) {
        is String -> JsonPrimitive(v)
        is Map<*, *> -> JsonObject(v.entries.associate { it.key.toString() to j(it.value) })
        is List<*> -> JsonArray(v.map(::j))
        is Boolean -> JsonPrimitive(v)
        is Number -> JsonPrimitive(v)
        else -> kotlinx.serialization.json.JsonNull
    }

    fun rows(table: String): List<Map<String, String>> = when (table) {
        "calls" -> calls.map { c ->
            buildMap {
                put("id", c.id)
                put("from_number", c.from)
                put("to_number", "+15035550100")
                put("direction", "in")
                put("source", "phone")
                put("started_at", ago(c.minutesAgo))
                put("status", if (c.live) "live" else "completed")
                put("urgency", if (c.urgent) "urgent" else "normal")
                put("answered_by", "ai")
                put("inbox_state", if (c.done) "done" else "open")
                put("unread", c.unread.toString())
                put("spam_likely", (c.outcome == "spam").toString())
                put("assistant_id", "a_maya")
                put("action_items", j(c.next?.let { listOf(mapOf("text" to it, "done" to false)) } ?: emptyList<Any>()).toString())
                put("fields", "[]")
                if (!c.live) {
                    put("duration_sec", c.seconds.toString())
                    put("ended_at", ago(c.minutesAgo - c.seconds / 60.0))
                }
                c.contact?.let { put("contact_id", it) }
                c.outcome?.let { put("outcome", it) }
                c.title?.let { put("title", it) }
                c.summary?.let { put("summary", it) }
                if (c.recording) put("recording_key", "demo/${c.id}.ogg")
            }
        }
        "contacts" -> contacts
        "assistants" -> listOf(mapOf("id" to "a_maya", "name" to "Maya", "created_at" to ago(90_000.0)))
        "bookings" -> listOf(
            mapOf("id" to "b_daniel", "call_id" to "call_daniel", "contact_id" to "c_daniel", "status" to "confirmed", "start_at" to ago(-(60 * 24 + 19) * 1.0)),
            mapOf("id" to "b_marcus", "call_id" to "call_marcus", "contact_id" to "c_marcus", "status" to "confirmed", "start_at" to ago(-(60 * 24 * 4 - 21) * 1.0)),
        )
        "transcript_segments" -> transcript.mapIndexed { i, (who, text) ->
            mapOf("id" to "s_sarah_$i", "call_id" to "call_sarah", "speaker" to who, "text" to text, "at_ms" to (i * 9000).toString())
        } + listOf(
            mapOf("id" to "s_live_0", "call_id" to "call_live", "speaker" to "agent", "text" to "Thanks for calling Brightwater Plumbing & Heating, this is Maya.", "at_ms" to "0"),
            mapOf("id" to "s_live_1", "call_id" to "call_live", "speaker" to "caller", "text" to "Hi, my kitchen faucet is leaking.", "at_ms" to "6000"),
        )
        else -> emptyList()
    }

    /** The rows as Electric's messages, then up-to-date. */
    fun messages(table: String): String = JsonArray(
        rows(table).map { row ->
            JsonObject(
                mapOf(
                    "key" to JsonPrimitive("\"public\".\"$table\"/\"${row["id"]}\""),
                    "value" to JsonObject(row.mapValues { JsonPrimitive(it.value) }),
                    "headers" to JsonObject(mapOf("operation" to JsonPrimitive("insert"))),
                ),
            )
        } + JsonObject(mapOf("headers" to JsonObject(mapOf("control" to JsonPrimitive("up-to-date"))))),
    ).toString()
}
