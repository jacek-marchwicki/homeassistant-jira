package com.jacek.test.app.power

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class SleepSchedulePolicyTest {

    @Test
    fun defaults_matchSpec() {
        assertFalse(SleepSchedulePolicy.DEFAULT_SLEEP_SCHEDULE_ENABLED)
        assertEquals(22 * 60 + 30, SleepSchedulePolicy.DEFAULT_SLEEP_TIME_MINUTES)
        assertEquals(6 * 60, SleepSchedulePolicy.DEFAULT_WAKE_TIME_MINUTES)
    }

    @Test
    fun clampAndConversions_handleBounds() {
        assertEquals(0, SleepSchedulePolicy.clampMinutesOfDay(-10))
        assertEquals(1439, SleepSchedulePolicy.clampMinutesOfDay(1440))
        assertEquals(1350, SleepSchedulePolicy.clampMinutesOfDay(1350))

        assertEquals(22, SleepSchedulePolicy.hourOf(1350))
        assertEquals(30, SleepSchedulePolicy.minuteOf(1350))
        assertEquals(23, SleepSchedulePolicy.hourOf(2000))
        assertEquals(59, SleepSchedulePolicy.minuteOf(2000))
        assertEquals(0, SleepSchedulePolicy.hourOf(-5))
        assertEquals(0, SleepSchedulePolicy.minuteOf(-5))

        assertEquals(1350, SleepSchedulePolicy.toMinutesOfDay(22, 30))
        assertEquals(360, SleepSchedulePolicy.toMinutesOfDay(6, 0))
    }

    @Test
    fun isInSleepWindow_overnightWindow_evaluatesBoundaries() {
        val sleep = SleepSchedulePolicy.toMinutesOfDay(22, 30)
        val wake = SleepSchedulePolicy.toMinutesOfDay(6, 0)

        assertFalse(SleepSchedulePolicy.isInSleepWindow(22 * 60 + 29, sleep, wake))
        assertTrue(SleepSchedulePolicy.isInSleepWindow(22 * 60 + 30, sleep, wake))
        assertTrue(SleepSchedulePolicy.isInSleepWindow(23 * 60 + 59, sleep, wake))
        assertTrue(SleepSchedulePolicy.isInSleepWindow(0, sleep, wake))
        assertTrue(SleepSchedulePolicy.isInSleepWindow(5 * 60 + 59, sleep, wake))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(6 * 60, sleep, wake))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(12 * 60, sleep, wake))
    }

    @Test
    fun isInSleepWindow_sameDayWindow_evaluatesBoundaries() {
        val sleep = SleepSchedulePolicy.toMinutesOfDay(13, 0)
        val wake = SleepSchedulePolicy.toMinutesOfDay(15, 0)

        assertFalse(SleepSchedulePolicy.isInSleepWindow(12 * 60 + 59, sleep, wake))
        assertTrue(SleepSchedulePolicy.isInSleepWindow(13 * 60, sleep, wake))
        assertTrue(SleepSchedulePolicy.isInSleepWindow(14 * 60 + 59, sleep, wake))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(15 * 60, sleep, wake))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(23 * 60, sleep, wake))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(2 * 60, sleep, wake))
    }

    @Test
    fun isInSleepWindow_equalTimes_alwaysReturnsFalse() {
        val same = SleepSchedulePolicy.toMinutesOfDay(22, 30)
        assertFalse(SleepSchedulePolicy.isInSleepWindow(same, same, same))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(0, same, same))
    }

    @Test
    fun isInSleepWindow_millisOverload_usesZoneId() {
        val warsaw = ZoneId.of("Europe/Warsaw")
        val sleep = SleepSchedulePolicy.toMinutesOfDay(22, 30)
        val wake = SleepSchedulePolicy.toMinutesOfDay(6, 0)

        val inside = ZonedDateTime.of(2026, 12, 20, 23, 15, 0, 0, warsaw).toInstant().toEpochMilli()
        val outside = ZonedDateTime.of(2026, 12, 20, 17, 0, 0, 0, warsaw).toInstant().toEpochMilli()

        assertTrue(SleepSchedulePolicy.isInSleepWindow(inside, warsaw, sleep, wake))
        assertFalse(SleepSchedulePolicy.isInSleepWindow(outside, warsaw, sleep, wake))
    }

    @Test
    fun computeNextTransition_overnightSchedule_picksNearestFutureEvent() {
        val warsaw = ZoneId.of("Europe/Warsaw")
        val sleep = SleepSchedulePolicy.toMinutesOfDay(22, 30)
        val wake = SleepSchedulePolicy.toMinutesOfDay(6, 0)

        // 20:00 -> ENTER_SLEEP at 22:30 same day
        val at2000 = ZonedDateTime.of(2026, 12, 20, 20, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        val expected2230 = ZonedDateTime.of(2026, 12, 20, 22, 30, 0, 0, warsaw).toInstant().toEpochMilli()
        assertEquals(
            SleepSchedulePolicy.NextTransition(expected2230, SleepSchedulePolicy.TransitionType.ENTER_SLEEP),
            SleepSchedulePolicy.computeNextTransition(at2000, warsaw, sleep, wake)
        )

        // 23:00 -> WAKE_UP at 06:00 next day
        val at2300 = ZonedDateTime.of(2026, 12, 20, 23, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        val expected0600NextDay = ZonedDateTime.of(2026, 12, 21, 6, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        assertEquals(
            SleepSchedulePolicy.NextTransition(expected0600NextDay, SleepSchedulePolicy.TransitionType.WAKE_UP),
            SleepSchedulePolicy.computeNextTransition(at2300, warsaw, sleep, wake)
        )

        // 02:00 -> WAKE_UP at 06:00 same day
        val at0200 = ZonedDateTime.of(2026, 12, 21, 2, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        assertEquals(
            SleepSchedulePolicy.NextTransition(expected0600NextDay, SleepSchedulePolicy.TransitionType.WAKE_UP),
            SleepSchedulePolicy.computeNextTransition(at0200, warsaw, sleep, wake)
        )

        // Exact 22:30:00.000 -> strictly future -> WAKE_UP at 06:00 next day
        assertEquals(
            SleepSchedulePolicy.NextTransition(expected0600NextDay, SleepSchedulePolicy.TransitionType.WAKE_UP),
            SleepSchedulePolicy.computeNextTransition(expected2230, warsaw, sleep, wake)
        )

        // Exact 06:00:00.000 -> strictly future -> ENTER_SLEEP at 22:30 same day
        val at0600 = ZonedDateTime.of(2026, 12, 20, 6, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        assertEquals(
            SleepSchedulePolicy.NextTransition(expected2230, SleepSchedulePolicy.TransitionType.ENTER_SLEEP),
            SleepSchedulePolicy.computeNextTransition(at0600, warsaw, sleep, wake)
        )
    }

    @Test
    fun computeNextTransition_equalTimes_returnsNull() {
        val warsaw = ZoneId.of("Europe/Warsaw")
        val now = ZonedDateTime.of(2026, 12, 20, 12, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        assertNull(SleepSchedulePolicy.computeNextTransition(now, warsaw, 1350, 1350))
    }

    @Test
    fun computeNextTransition_handlesDstSpringForwardAndFallBack() {
        val warsaw = ZoneId.of("Europe/Warsaw")
        val sleep = SleepSchedulePolicy.toMinutesOfDay(22, 30)
        val wake = SleepSchedulePolicy.toMinutesOfDay(6, 0)

        // Spring forward night: 2026-03-28 23:00 -> 2026-03-29 06:00 (23-hour day)
        val beforeSpringDst = ZonedDateTime.of(2026, 3, 28, 23, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        val springWake = ZonedDateTime.of(2026, 3, 29, 6, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        assertEquals(
            SleepSchedulePolicy.NextTransition(springWake, SleepSchedulePolicy.TransitionType.WAKE_UP),
            SleepSchedulePolicy.computeNextTransition(beforeSpringDst, warsaw, sleep, wake)
        )

        // Fall back night: 2026-10-24 23:00 -> 2026-10-25 06:00 (25-hour day)
        val beforeFallDst = ZonedDateTime.of(2026, 10, 24, 23, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        val fallWake = ZonedDateTime.of(2026, 10, 25, 6, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        assertEquals(
            SleepSchedulePolicy.NextTransition(fallWake, SleepSchedulePolicy.TransitionType.WAKE_UP),
            SleepSchedulePolicy.computeNextTransition(beforeFallDst, warsaw, sleep, wake)
        )
    }
}
