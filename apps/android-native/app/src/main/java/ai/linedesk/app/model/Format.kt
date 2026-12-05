package ai.linedesk.app.model

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Numbers, times and durations as the phone's locale writes them. Words ("Yesterday") come from ui/Words.kt. */
object Format {
    /** A US or Canadian number as `(503) 555-0142`; any other number as it is stored (E.164). */
    fun phone(e164: String): String {
        val digits = e164.filter(Char::isDigit)
        if (!e164.startsWith("+1") || digits.length != 11) return e164
        val d = digits.drop(1)
        return "(${d.substring(0, 3)}) ${d.substring(3, 6)}-${d.substring(6, 10)}"
    }

    /** A call's length: `2:14`, `1:02:05`. */
    fun duration(seconds: Int): String {
        val s = maxOf(0, seconds)
        return if (s >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s % 3600 / 60, s % 60)
        else String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    }

    /** Two letters for the account's circle: "MB" for Mike Brennan; "#" without a name. */
    fun initials(name: String?): String {
        if (name.isNullOrBlank() || !name.first().isLetter()) return "#"
        return name.split(" ").filter { it.isNotBlank() }.take(2).map { it.first().uppercaseChar() }.joinToString("").ifEmpty { "#" }
    }

    fun time(at: Instant, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String =
        DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale).format(at.atZone(zone))

    fun date(at: Instant, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String =
        DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(at.atZone(zone))

    fun dateTime(at: Instant, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String =
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale).format(at.atZone(zone))

    fun weekday(at: Instant, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String =
        DateTimeFormatter.ofPattern("EEEE", locale).format(at.atZone(zone))

    /** "Thu 9:00 AM" for a booking. */
    fun weekdayTime(at: Instant, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String =
        DateTimeFormatter.ofPattern("EEE", locale).format(at.atZone(zone)) + " " + time(at, zone, locale)

    /** How a date sits relative to today: 0 today, 1 yesterday, 2..6 this week, else null. */
    fun daysAgo(at: Instant, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): Long? {
        val days = java.time.temporal.ChronoUnit.DAYS.between(at.atZone(zone).toLocalDate(), now.atZone(zone).toLocalDate())
        return days.takeIf { it in 0..6 }
    }
}
