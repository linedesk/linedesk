package ai.linedesk.app.api

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.time.temporal.ChronoField

/** One synced row as read sync sends it: column name (snake_case, as in packages/db/src/schema.ts) to value. */
typealias Row = Map<String, JsonElement>

val json = Json { ignoreUnknownKeys = true }

/** A text value; read sync sends every column as text, the API sends JSON types. */
fun JsonElement?.str(): String? = (this as? JsonPrimitive)?.takeIf { this !is JsonNull }?.contentOrNull

fun JsonElement?.obj(): JsonObject? = this as? JsonObject

fun JsonElement?.arr(): JsonArray? = this as? JsonArray

fun JsonElement?.bool(): Boolean? = (this as? JsonPrimitive)?.let { it.booleanOrNull ?: it.contentOrNull?.let { s -> s == "t" || s == "true" } }

operator fun JsonElement?.get(key: String): JsonElement? = (this as? JsonObject)?.get(key)

fun Row.string(key: String): String? = this[key].str()

fun Row.int(key: String): Int? = (this[key] as? JsonPrimitive)?.let { it.intOrNull ?: it.contentOrNull?.toDoubleOrNull()?.toInt() }

fun Row.bool(key: String): Boolean? = this[key].bool()

fun Row.instant(key: String): Instant? = string(key)?.let(Timestamp::parse)

/** A json or jsonb column: parsed when it came as text. */
fun Row.json(key: String): JsonElement? {
    val value = this[key] ?: return null
    val text = (value as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return value
    return runCatching { json.parseToJsonElement(text) }.getOrNull()
}

fun jsonOf(vararg pairs: Pair<String, Any?>): JsonObject = JsonObject(pairs.associate { (k, v) -> k to toJson(v) })

fun toJson(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is JsonElement -> v
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to toJson(x) })
    is List<*> -> JsonArray(v.map(::toJson))
    else -> JsonPrimitive(v.toString())
}

/** Timestamps as Postgres writes them (`2026-12-03 09:38:00.123456+00`) and as ISO 8601 (`2026-12-03T09:38:00Z`). */
object Timestamp {
    private val postgres: DateTimeFormatter = DateTimeFormatterBuilder()
        .appendPattern("yyyy-MM-dd[ ]['T']HH:mm:ss")
        .optionalStart().appendFraction(ChronoField.NANO_OF_SECOND, 0, 9, true).optionalEnd()
        .optionalStart().appendOffset("+HH:mm", "Z").optionalEnd()
        .optionalStart().appendOffset("+HH", "Z").optionalEnd()
        .toFormatter()

    fun parse(value: String): Instant? = runCatching {
        val s = value.trim()
        runCatching { OffsetDateTime.parse(s, postgres).toInstant() }.getOrElse {
            java.time.LocalDateTime.parse(s.replace(' ', 'T')).toInstant(java.time.ZoneOffset.UTC)
        }
    }.getOrNull()

    /** For action inputs (`call.remind` takes an ISO time). */
    fun iso(instant: Instant): String = DateTimeFormatter.ISO_INSTANT.format(instant)
}
