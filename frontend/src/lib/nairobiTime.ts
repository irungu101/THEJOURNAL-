/** Nairobi time helpers. All event times use Africa/Nairobi (UTC+3, no DST). */
export const EAT_OFFSET_MS = 3 * 60 * 60 * 1000

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

export interface NairobiParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  weekday: number
}

export function nairobiParts(date: Date): NairobiParts {
  const shifted = new Date(date.getTime() + EAT_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  }
}

export function fromNairobiParts(parts: {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}): Date {
  return new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) -
      EAT_OFFSET_MS,
  )
}

export function nairobiDateKey(date: Date): string {
  const p = nairobiParts(date)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function toNairobiInput(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  const p = nairobiParts(date)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

export function fromNairobiInput(value: string): Date | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!match) return null
  return fromNairobiParts({
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  })
}

export function formatNairobiPlain(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  const p = nairobiParts(date)
  return `${WEEKDAYS[p.weekday]} ${String(p.day).padStart(2, '0')} ${
    MONTHS[p.month - 1]
  } ${p.year}, ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

export function formatNairobiShort(date: Date): string {
  const p = nairobiParts(date)
  return `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.month - 1]}, ${String(
    p.hour,
  ).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

export function formatNairobiRange(start: Date, end: Date): string {
  const a = nairobiParts(start)
  const b = nairobiParts(end)
  if (nairobiDateKey(start) === nairobiDateKey(end)) {
    return `${formatNairobiPlain(start)} to ${String(b.hour).padStart(2, '0')}:${String(
      b.minute,
    ).padStart(2, '0')}`
  }
  return `${WEEKDAYS[a.weekday]} ${a.day} ${MONTHS[a.month - 1]}, ${String(
    a.hour,
  ).padStart(2, '0')}:${String(a.minute).padStart(2, '0')} to ${
    WEEKDAYS[b.weekday]
  } ${b.day} ${MONTHS[b.month - 1]}, ${String(b.hour).padStart(2, '0')}:${String(
    b.minute,
  ).padStart(2, '0')}`
}

export function formatDurationMinutes(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes))
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const days = Math.floor(minutes / 1440)
  const restAfterDays = minutes % 1440
  const hours = Math.floor(restAfterDays / 60)
  const mins = restAfterDays % 60
  const parts: string[] = []
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`)
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`)
  if (mins) parts.push(`${mins} minute${mins === 1 ? '' : 's'}`)
  return parts.join(' ')
}

export { WEEKDAYS, MONTHS }
