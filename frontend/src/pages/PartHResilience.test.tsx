import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getJson } from '../features/auth/apiClient'
import { reportClientError } from '../lib/clientErrorReporter'
import { resetPollStorageForTests } from '../lib/poller'
import {
  acquirePollLock,
  backoffDelay,
  jitteredDelay,
  parseRetryAfterMs,
  releasePollLock,
} from '../lib/poller'
import { useSharedPoll } from '../lib/useSharedPoll'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  try {
    window.localStorage?.clear()
  } catch {
    // localStorage is unavailable in this test environment.
  }
  resetPollStorageForTests()
})

describe('polling helpers', () => {
  it('applies ±20 percent jitter', () => {
    expect(jitteredDelay(10000, 0)).toBe(8000)
    expect(jitteredDelay(10000, 0.5)).toBe(10000)
    expect(jitteredDelay(10000, 1)).toBe(12000)
    for (const random of [0.1, 0.37, 0.9]) {
      const delay = jitteredDelay(5000, random)
      expect(delay).toBeGreaterThanOrEqual(4000)
      expect(delay).toBeLessThanOrEqual(6000)
    }
  })

  it('backs off exponentially after errors', () => {
    const one = backoffDelay(1000, 1, 0.5)
    const two = backoffDelay(1000, 2, 0.5)
    const three = backoffDelay(1000, 3, 0.5)
    expect(one).toBe(2000)
    expect(two).toBe(4000)
    expect(three).toBe(8000)
    expect(backoffDelay(1000, 5, 0.5)).toBe(32000)
  })

  it('parses Retry-After seconds and HTTP dates', () => {
    expect(parseRetryAfterMs('12')).toBe(12000)
    expect(parseRetryAfterMs('2.5')).toBe(2500)
    const now = Date.parse('2026-12-29T10:00:00Z')
    expect(parseRetryAfterMs('Tue, 29 Dec 2026 10:00:08 GMT', now)).toBe(8000)
    expect(parseRetryAfterMs(null)).toBeNull()
    expect(parseRetryAfterMs('not a date')).toBeNull()
  })

  it('allows only one polling tab per browser through a shared lease', () => {
    const tabA = 'tab-a'
    const tabB = 'tab-b'
    expect(acquirePollLock('notifications', tabA, 1000, 5000)).toBe(true)
    expect(acquirePollLock('notifications', tabB, 2000, 5000)).toBe(false)
    expect(acquirePollLock('notifications', tabA, 2000, 5000)).toBe(true)
    expect(acquirePollLock('notifications', tabB, 7000, 5000)).toBe(true)
    releasePollLock('notifications', tabA)
    expect(acquirePollLock('notifications', tabA, 7100, 5000)).toBe(false)
    expect(acquirePollLock('notifications', tabA, 12001, 5000)).toBe(true)
  })
})

function PollProbe({ poll }: { poll: () => Promise<number | void> }) {
  const { stalled, retry } = useSharedPoll({
    key: 'probe',
    enabled: true,
    baseMs: 1000,
    poll,
  })
  return (
    <div>
      <span role="status">{stalled ? 'Reconnecting…' : 'Live'}</span>
      <button onClick={retry} type="button">
        Retry
      </button>
    </div>
  )
}

describe('shared poller hook', () => {
  beforeEach(() => {
    resetPollStorageForTests()
  })

  it('honours 429 Retry-After, stops after five failures and retries on demand', async () => {
    vi.useFakeTimers()
    const poll = vi.fn().mockRejectedValue(new ApiError('Too many requests', 429, {}, false, 7000))
    render(<PollProbe poll={poll} />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(poll).toHaveBeenCalledTimes(1)
    // Backoff (max ~2.4s) is shorter than Retry-After 7s, so 7s wins.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6500)
    })
    expect(poll).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700)
    })
    expect(poll).toHaveBeenCalledTimes(2)
    // Three more failures reach five consecutive failures.
    for (const ms of [9000, 31000, 65000]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
      })
    }
    expect(poll).toHaveBeenCalledTimes(5)
    expect(screen.getByRole('status')).toHaveTextContent('Reconnecting…')
    const callsWhenStalled = poll.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000)
    })
    expect(poll.mock.calls.length).toBe(callsWhenStalled)
    poll.mockResolvedValue(undefined)
    await act(async () => {
      screen.getByRole('button', { name: 'Retry' }).click()
      await Promise.resolve()
    })
    expect(poll.mock.calls.length).toBe(callsWhenStalled + 1)
    expect(screen.getByRole('status')).toHaveTextContent('Live')
  })
})

describe('client request resilience', () => {
  it('deduplicates identical simultaneous GET requests', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ results: [1] }),
    }) as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)
    const [a, b] = await Promise.all([
      getJson<{ results: number[] }>('/dedupe-test/'),
      getJson<{ results: number[] }>('/dedupe-test/'),
    ])
    expect(a).toEqual({ results: [1] })
    expect(b).toEqual({ results: [1] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports client errors without personal data and caps the rate', () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 204 }) as Response)
    vi.stubGlobal('fetch', fetchMock)
    for (let i = 0; i < 5; i += 1) {
      reportClientError({
        message: `Boom for reader@example.test on 0712345678 #${i}`,
        source: 'https://example.test/app.js',
        line: 10,
        column: 2,
        stack: 'Error at reader@example.test',
      })
    }
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const call = fetchMock.mock.calls[0] as unknown as [{}, { body: string }]
    const body = call[1].body
    expect(body).not.toContain('reader@example.test')
    expect(body).not.toContain('0712345678')
    expect(body.length).toBeLessThanOrEqual(4096)
  })
})
