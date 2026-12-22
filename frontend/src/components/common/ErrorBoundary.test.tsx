import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

let shouldThrow = true

function BombScreen() {
  if (shouldThrow) throw new Error('boom')
  return <p>Recovered screen</p>
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    shouldThrow = true
    window.history.pushState({}, '', '/')
  })

  it('names the failed screen, logs the real error and offers Try again', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    window.history.pushState({}, '', '/studio/finance')
    shouldThrow = true
    render(
      <ErrorBoundary>
        <BombScreen />
      </ErrorBoundary>,
    )

    expect(
      screen.getByRole('heading', { name: /Finances screen/ }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(consoleError).toHaveBeenCalled()
    expect(String(consoleError.mock.calls[0][1])).toContain('boom')

    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('Recovered screen')).toBeInTheDocument()
  })
})
