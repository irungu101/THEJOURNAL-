import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WakingNotice from '../../components/common/WakingNotice'
import { getJson } from './apiClient'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('apiClient 503 handling', () => {
  it('retries a GET request while the server is busy and then succeeds', async () => {
    vi.useFakeTimers()
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        return {
          ok: false,
          status: 503,
          headers: { get: (name: string) => (name === 'Retry-After' ? '5' : null) },
          json: async () => ({
            detail: 'The service is busy right now. Please try again in a moment.',
            retry_after: 5,
          }),
        } as unknown as Response
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ results: [] }),
      } as unknown as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    const promise = getJson<{ results: unknown[] }>('/articles/')
    await vi.advanceTimersByTimeAsync(500)

    await expect(promise).resolves.toEqual({ results: [] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not retry a busy response without a Retry-After header', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 503,
      headers: { get: () => null },
      json: async () => ({ detail: 'The service is busy right now.' }),
    }) as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    await expect(getJson('/articles/')).rejects.toMatchObject({ status: 503 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows a calm notice when the service is busy', () => {
    render(<WakingNotice />)
    act(() => {
      window.dispatchEvent(new CustomEvent('api-busy', { detail: true }))
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'The service is busy right now',
    )
  })
})
