import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import DateTimePicker from './DateTimePicker'
import { MONTHS, nairobiParts } from '../../lib/nairobiTime'

function Harness({
  onChangeSpy,
  nextFocusId,
}: {
  onChangeSpy?: (date: Date | null) => void
  nextFocusId?: string
}) {
  const [value, setValue] = useState<Date | null>(null)
  return (
    <div>
      <DateTimePicker
        disablePast
        id="when"
        label="Start"
        nextFocusId={nextFocusId}
        onChange={(date) => {
          setValue(date)
          onChangeSpy?.(date)
        }}
        value={value}
      />
      <input aria-label="Next field" id="next-field" />
    </div>
  )
}

function openAtFutureDay() {
  const future = new Date(Date.now() + 45 * 86400000)
  const target = nairobiParts(future)
  const dialog = screen.getByRole('dialog', { name: 'Start' })
  for (let step = 0; step < 6; step += 1) {
    const header = dialog.querySelector('.dtp-month-bar strong')?.textContent ?? ''
    const [monthName, yearText] = header.split(' ')
    const current = Number(yearText) * 12 + MONTHS.indexOf(monthName)
    const wanted = target.year * 12 + (target.month - 1)
    if (current >= wanted) break
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next month' }))
  }
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: `${target.day} ${MONTHS[target.month - 1]} ${target.year}`,
    }),
  )
  return { dialog, target }
}

describe('DateTimePicker', () => {
  it('shows a plain-language value and only writes after OK', async () => {
    const spy = vi.fn()
    render(<Harness onChangeSpy={spy} nextFocusId="next-field" />)
    fireEvent.click(screen.getByLabelText('Start'))
    expect(screen.getByText('Nairobi time')).toBeInTheDocument()
    const { dialog, target } = openAtFutureDay()
    fireEvent.change(within(dialog).getByLabelText('Hour (24-hour clock)'), {
      target: { value: '18' },
    })
    fireEvent.change(within(dialog).getByLabelText('Minute'), {
      target: { value: '30' },
    })
    expect(spy).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0]?.[0].toISOString()).toBe(
      new Date(
        Date.UTC(target.year, target.month - 1, target.day, 18, 30) - 3 * 3600000,
      ).toISOString(),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(new RegExp(`${target.year}, 18:30`))).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.activeElement).toBe(screen.getByLabelText('Next field'))
  })

  it('discards changes on Escape, Cancel and an outside click', () => {
    const spy = vi.fn()
    render(<Harness onChangeSpy={spy} />)
    fireEvent.click(screen.getByLabelText('Start'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Start'))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Start'))
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(spy).not.toHaveBeenCalled()
  })

  it('disables past dates, supports arrow keys and shows clear', () => {
    // Fix the clock mid-month so past days always exist in the visible month.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T09:00:00Z'))
    const spy = vi.fn()
    render(<Harness onChangeSpy={spy} />)
    fireEvent.click(screen.getByLabelText('Start'))
    const dialog = screen.getByRole('dialog', { name: 'Start' })
    const dayButtons = within(dialog)
      .getAllByRole('button')
      .filter((button) => /\d+ \w{3} \d{4}/.test(button.getAttribute('aria-label') ?? ''))
    expect(dayButtons.some((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    const enabledDays = dayButtons.filter(
      (button) => !(button as HTMLButtonElement).disabled,
    )
    const selectedBefore = dialog.querySelector('.dtp-day.is-selected')?.textContent
    enabledDays[0].focus()
    fireEvent.keyDown(enabledDays[0], { key: 'ArrowRight' })
    const selectedAfter = dialog.querySelector('.dtp-day.is-selected')?.textContent
    expect(selectedAfter).not.toBe(selectedBefore)

    openAtFutureDay()
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(spy).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Clear Start' }))
    expect(spy).toHaveBeenLastCalledWith(null)
    vi.useRealTimers()
  })
})
