import { describe, expect, it } from 'vitest'
import {
  formatDurationMinutes,
  formatNairobiPlain,
  formatNairobiRange,
  fromNairobiInput,
  fromNairobiParts,
  nairobiDateKey,
  nairobiParts,
  toNairobiInput,
} from './nairobiTime'

describe('Nairobi time helpers', () => {
  it('converts a Nairobi wall time to UTC independent of the device timezone', () => {
    const date = fromNairobiParts({ year: 2026, month: 12, day: 30, hour: 18, minute: 0 })
    expect(date.toISOString()).toBe('2026-12-30T15:00:00.000Z')
    expect(nairobiParts(date)).toMatchObject({
      year: 2026,
      month: 12,
      day: 30,
      hour: 18,
      minute: 0,
    })
    expect(formatNairobiPlain(date)).toBe('Wed 30 Dec 2026, 18:00')
    expect(nairobiDateKey(date)).toBe('2026-12-30')
  })

  it('round-trips the form input format', () => {
    const date = fromNairobiInput('2026-12-30T18:00')
    expect(date?.toISOString()).toBe('2026-12-30T15:00:00.000Z')
    expect(toNairobiInput(date)).toBe('2026-12-30T18:00')
  })

  it('stays correct when the process timezone is America/New_York', () => {
    const original = process.env.TZ
    process.env.TZ = 'America/New_York'
    try {
      const date = fromNairobiInput('2027-01-02T00:30')
      expect(date?.toISOString()).toBe('2027-01-01T21:30:00.000Z')
      expect(formatNairobiPlain(date)).toBe('Sat 02 Jan 2027, 00:30')
      expect(nairobiDateKey(date!)).toBe('2027-01-02')
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  it('formats same-day and multi-day ranges and durations', () => {
    const start = fromNairobiParts({ year: 2026, month: 12, day: 30, hour: 18, minute: 0 })
    const sameDayEnd = fromNairobiParts({ year: 2026, month: 12, day: 30, hour: 21, minute: 0 })
    const nextDayEnd = fromNairobiParts({ year: 2026, month: 12, day: 31, hour: 9, minute: 10 })
    expect(formatNairobiRange(start, sameDayEnd)).toBe('Wed 30 Dec 2026, 18:00 to 21:00')
    expect(formatNairobiRange(start, nextDayEnd)).toBe(
      'Wed 30 Dec, 18:00 to Thu 31 Dec, 09:10',
    )
    expect(formatDurationMinutes(180)).toBe('3 hours')
    expect(formatDurationMinutes(45)).toBe('45 minutes')
    expect(formatDurationMinutes(1500)).toBe('1 day 1 hour')
  })
})
