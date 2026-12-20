package com.jacek.test.app.power

import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * Pure policy for evaluating sleep-time schedules and computing the next sleep/wake transition.
 */
object SleepSchedulePolicy {

    const val DEFAULT_SLEEP_SCHEDULE_ENABLED: Boolean = false
    const val DEFAULT_SLEEP_TIME_MINUTES: Int = 22 * 60 + 30
    const val DEFAULT_WAKE_TIME_MINUTES: Int = 6 * 60
    const val MINUTES_PER_DAY: Int = 24 * 60

    enum class TransitionType {
        ENTER_SLEEP,
        WAKE_UP
    }

    data class NextTransition(
        val triggerAtMillis: Long,
        val type: TransitionType
    )

    fun clampMinutesOfDay(minutes: Int): Int = minutes.coerceIn(0, MINUTES_PER_DAY - 1)

    fun hourOf(minutesOfDay: Int): Int = clampMinutesOfDay(minutesOfDay) / 60

    fun minuteOf(minutesOfDay: Int): Int = clampMinutesOfDay(minutesOfDay) % 60

    fun toMinutesOfDay(hour: Int, minute: Int): Int {
        val clampedHour = hour.coerceIn(0, 23)
        val clampedMinute = minute.coerceIn(0, 59)
        return clampedHour * 60 + clampedMinute
    }

    /**
     * Returns true when [nowMinutes] lies within `[sleepTimeMinutes, wakeTimeMinutes)`.
     * Overnight windows (`sleepTimeMinutes > wakeTimeMinutes`, e.g. 22:30 -> 06:00) wrap midnight.
     * Equal sleep and wake times represent an empty window and always return false.
     */
    fun isInSleepWindow(
        nowMinutes: Int,
        sleepTimeMinutes: Int,
        wakeTimeMinutes: Int
    ): Boolean {
        val now = clampMinutesOfDay(nowMinutes)
        val sleep = clampMinutesOfDay(sleepTimeMinutes)
        val wake = clampMinutesOfDay(wakeTimeMinutes)

        if (sleep == wake) return false

        return if (sleep > wake) {
            now >= sleep || now < wake
        } else {
            now in sleep until wake
        }
    }

    fun isInSleepWindow(
        nowMillis: Long,
        zoneId: ZoneId,
        sleepTimeMinutes: Int,
        wakeTimeMinutes: Int
    ): Boolean {
        val localTime = Instant.ofEpochMilli(nowMillis).atZone(zoneId).toLocalTime()
        val nowMinutes = localTime.hour * 60 + localTime.minute
        return isInSleepWindow(
            nowMinutes = nowMinutes,
            sleepTimeMinutes = sleepTimeMinutes,
            wakeTimeMinutes = wakeTimeMinutes
        )
    }

    /**
     * Computes the earliest strictly-future transition (`> nowMillis`) between [sleepTimeMinutes]
     * and [wakeTimeMinutes] in [zoneId], or `null` if both times are equal.
     */
    fun computeNextTransition(
        nowMillis: Long,
        zoneId: ZoneId,
        sleepTimeMinutes: Int,
        wakeTimeMinutes: Int
    ): NextTransition? {
        val sleep = clampMinutesOfDay(sleepTimeMinutes)
        val wake = clampMinutesOfDay(wakeTimeMinutes)
        if (sleep == wake) return null

        val nowZoned = Instant.ofEpochMilli(nowMillis).atZone(zoneId)
        val nextSleepMillis = nextOccurrenceMillis(nowZoned, nowMillis, sleep)
        val nextWakeMillis = nextOccurrenceMillis(nowZoned, nowMillis, wake)

        return if (nextSleepMillis <= nextWakeMillis) {
            NextTransition(triggerAtMillis = nextSleepMillis, type = TransitionType.ENTER_SLEEP)
        } else {
            NextTransition(triggerAtMillis = nextWakeMillis, type = TransitionType.WAKE_UP)
        }
    }

    private fun nextOccurrenceMillis(
        nowZoned: ZonedDateTime,
        nowMillis: Long,
        minutesOfDay: Int
    ): Long {
        val targetTime = LocalTime.of(hourOf(minutesOfDay), minuteOf(minutesOfDay))
        val todayCandidate = ZonedDateTime.of(nowZoned.toLocalDate(), targetTime, nowZoned.zone)
        val todayMillis = todayCandidate.toInstant().toEpochMilli()
        if (todayMillis > nowMillis) {
            return todayMillis
        }
        return ZonedDateTime.of(nowZoned.toLocalDate().plusDays(1), targetTime, nowZoned.zone)
            .toInstant()
            .toEpochMilli()
    }
}
