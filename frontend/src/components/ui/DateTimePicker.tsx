import { CalendarDays, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MONTHS,
  WEEKDAYS,
  formatNairobiPlain,
  fromNairobiParts,
  nairobiDateKey,
  nairobiParts,
} from '../../lib/nairobiTime'
import './DateTimePicker.css'

interface DateTimePickerProps {
  id: string
  label: string
  value: Date | null
  onChange: (date: Date | null) => void
  minDate?: Date | null
  disablePast?: boolean
  error?: string
  warning?: string
  hint?: string
  placeholder?: string
  nextFocusId?: string
}

const MINUTE_STEPS = Array.from({ length: 12 }, (_, index) => index * 5)
const HOURS = Array.from({ length: 24 }, (_, index) => index)

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dayKey(year: number, month: number, day: number) {
  return `${year}-${pad(month)}-${pad(day)}`
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function firstWeekday(year: number, month: number) {
  return new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
}

function DateTimePicker({
  id,
  label,
  value,
  onChange,
  minDate = null,
  disablePast = false,
  error,
  warning,
  hint,
  placeholder = 'Choose date and time',
  nextFocusId,
}: DateTimePickerProps) {
  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(2026)
  const [viewMonth, setViewMonth] = useState(1)
  const [draftDate, setDraftDate] = useState<{ year: number; month: number; day: number } | null>(null)
  const [draftHour, setDraftHour] = useState(18)
  const [draftMinute, setDraftMinute] = useState(0)
  const [draftError, setDraftError] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const now = useMemo(() => new Date(), [open])
  const todayKey = nairobiDateKey(now)

  function openPicker() {
    const base = value ?? (minDate && minDate > now ? minDate : now)
    const p = nairobiParts(base)
    setViewYear(p.year)
    setViewMonth(p.month)
    setDraftDate({ year: p.year, month: p.month, day: p.day })
    setDraftHour(value ? p.hour : Math.min(23, p.hour + 1))
    setDraftMinute(value ? p.minute : 0)
    setDraftError('')
    setOpen(true)
  }

  function closePicker(refocus = true) {
    setOpen(false)
    setDraftError('')
    if (refocus) triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        closePicker(false)
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closePicker(true)
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function dayDisabled(year: number, month: number, day: number) {
    const key = dayKey(year, month, day)
    const cell = fromNairobiParts({ year, month, day, hour: 0, minute: 0 })
    const cellEnd = fromNairobiParts({ year, month, day, hour: 23, minute: 59 })
    if (disablePast && key < todayKey) return true
    if (minDate && cellEnd.getTime() < minDate.getTime()) return true
    if (!minDate && cell < now && disablePast) return true
    return false
  }

  function timeDisabled(hour: number, minute: number) {
    if (!draftDate) return true
    const candidate = fromNairobiParts({ ...draftDate, hour, minute })
    if (disablePast && candidate.getTime() < now.getTime()) return true
    if (minDate && candidate.getTime() < minDate.getTime()) return true
    return false
  }

  function shiftMonth(direction: number) {
    let month = viewMonth + direction
    let year = viewYear
    if (month < 1) {
      month = 12
      year -= 1
    } else if (month > 12) {
      month = 1
      year += 1
    }
    setViewYear(year)
    setViewMonth(month)
  }

  function moveFocusedDay(delta: number) {
    const anchor = draftDate
      ? fromNairobiParts({ ...draftDate, hour: 12, minute: 0 })
      : fromNairobiParts({ year: viewYear, month: viewMonth, day: 1, hour: 12, minute: 0 })
    const shifted = nairobiParts(new Date(anchor.getTime() + delta * 86400000))
    const candidate = { year: shifted.year, month: shifted.month, day: shifted.day }
    if (dayDisabled(candidate.year, candidate.month, candidate.day)) return
    setDraftDate(candidate)
    setViewYear(candidate.year)
    setViewMonth(candidate.month)
    const node = document.getElementById(`${id}-day-${dayKey(candidate.year, candidate.month, candidate.day)}`)
    node?.focus()
  }

  function onGridKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveFocusedDay(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveFocusedDay(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocusedDay(-7)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocusedDay(7)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closePicker(true)
    }
  }

  function confirm() {
    if (!draftDate) {
      setDraftError('Choose a date.')
      return
    }
    const combined = fromNairobiParts({ ...draftDate, hour: draftHour, minute: draftMinute })
    if (disablePast && combined.getTime() < new Date().getTime()) {
      setDraftError('Choose a time in the future.')
      return
    }
    if (minDate && combined.getTime() < minDate.getTime()) {
      setDraftError('Choose a date and time after the start.')
      return
    }
    onChange(combined)
    setOpen(false)
    setDraftError('')
    window.setTimeout(() => {
      const next = nextFocusId ? document.getElementById(nextFocusId) : null
      if (next) {
        next.focus()
      } else {
        triggerRef.current?.focus()
      }
    }, 0)
  }

  const cells = useMemo(() => {
    const total = daysInMonth(viewYear, viewMonth)
    const offset = firstWeekday(viewYear, viewMonth)
    const list: Array<{ day: number; current: boolean } | null> = []
    for (let i = 0; i < offset; i += 1) list.push(null)
    for (let day = 1; day <= total; day += 1) list.push({ day, current: true })
    while (list.length % 7 !== 0) list.push(null)
    return list
  }, [viewMonth, viewYear])

  const displayValue = value ? formatNairobiPlain(value) : ''
  const selectedKey = draftDate ? dayKey(draftDate.year, draftDate.month, draftDate.day) : ''

  return (
    <div className="dtp" ref={rootRef}>
      <span className="dtp-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="dtp-field-wrap">
        <button
          aria-describedby={`${id}-help`}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-invalid={Boolean(error)}
          aria-labelledby={`${id}-label`}
          className="dtp-field"
          id={id}
          onClick={() => (open ? closePicker(true) : openPicker())}
          ref={triggerRef}
          type="button"
        >
          <CalendarDays aria-hidden="true" size={16} />
          <span className={displayValue ? 'dtp-value' : 'dtp-placeholder'}>
            {displayValue || placeholder}
          </span>
        </button>
        {value && (
          <button
            aria-label={`Clear ${label}`}
            className="dtp-clear"
            onClick={() => onChange(null)}
            type="button"
          >
            <X aria-hidden="true" size={14} />
          </button>
        )}
      </div>
      {hint && !error && (
        <span className="dtp-hint" id={`${id}-help`}>
          {hint}
        </span>
      )}
      {error && <span className="dtp-error">{error}</span>}
      {warning && !error && <span className="dtp-warning">{warning}</span>}

      {open && (
        <div
          aria-label={label}
          aria-modal="true"
          className="dtp-popover"
          role="dialog"
        >
          <div className="dtp-handle" aria-hidden="true" />
          <div className="dtp-month-bar">
            <button
              aria-label="Previous month"
              className="dtp-nav"
              onClick={() => shiftMonth(-1)}
              type="button"
            >
              ‹
            </button>
            <strong>
              {MONTHS[viewMonth - 1]} {viewYear}
            </strong>
            <button
              aria-label="Next month"
              className="dtp-nav"
              onClick={() => shiftMonth(1)}
              type="button"
            >
              ›
            </button>
          </div>
          <div className="dtp-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="dtp-grid" onKeyDown={onGridKeyDown} ref={gridRef} role="group" aria-label="Calendar days">
            {cells.map((cell, index) => {
              if (!cell) return <span className="dtp-empty" key={`empty-${index}`} />
              const key = dayKey(viewYear, viewMonth, cell.day)
              const disabled = dayDisabled(viewYear, viewMonth, cell.day)
              const selected = key === selectedKey
              return (
                <button
                  aria-label={`${cell.day} ${MONTHS[viewMonth - 1]} ${viewYear}`}
                  aria-pressed={selected}
                  className={`dtp-day${selected ? ' is-selected' : ''}`}
                  disabled={disabled}
                  id={`${id}-day-${key}`}
                  key={key}
                  onClick={() => setDraftDate({ year: viewYear, month: viewMonth, day: cell.day })}
                  type="button"
                >
                  {cell.day}
                </button>
              )
            })}
          </div>
          <div className="dtp-time-row">
            <label className="dtp-time">
              <span>Hour</span>
              <select
                aria-label="Hour (24-hour clock)"
                onChange={(event) => setDraftHour(Number(event.target.value))}
                value={draftHour}
              >
                {HOURS.map((hour) => (
                  <option disabled={timeDisabled(hour, draftMinute)} key={hour} value={hour}>
                    {pad(hour)}
                  </option>
                ))}
              </select>
            </label>
            <label className="dtp-time">
              <span>Minute</span>
              <select
                aria-label="Minute"
                onChange={(event) => setDraftMinute(Number(event.target.value))}
                value={draftMinute}
              >
                {MINUTE_STEPS.map((minute) => (
                  <option disabled={timeDisabled(draftHour, minute)} key={minute} value={minute}>
                    {pad(minute)}
                  </option>
                ))}
              </select>
            </label>
            <span className="dtp-zone">Nairobi time</span>
          </div>
          {draftError && (
            <p className="dtp-error" role="alert">
              {draftError}
            </p>
          )}
          <div className="dtp-footer">
            <button className="button button-outline" onClick={() => closePicker(true)} type="button">
              Cancel
            </button>
            <button className="button button-primary" onClick={confirm} type="button">
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default DateTimePicker
