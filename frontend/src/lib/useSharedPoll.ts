import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../features/auth/apiClient'
import {
  POLL_MAX_FAILURES,
  acquirePollLock,
  backoffDelay,
  isPollLeader,
  jitteredDelay,
  releasePollLock,
} from './poller'

export interface SharedPollOptions {
  /** Shared key so only one tab per browser polls. */
  key: string
  enabled: boolean
  baseMs: number
  /** Work to do on each poll. Return a number to change the next base interval. */
  poll: () => Promise<number | void>
}

export interface SharedPollState {
  stalled: boolean
  retry: () => void
}

/**
 * Shared, jittered poller:
 * - ±20% jitter on the normal interval
 * - exponential backoff on errors
 * - HTTP 429 honours Retry-After
 * - pauses while the tab is hidden
 * - stops after 5 consecutive failures and offers a manual Retry
 * - one polling tab per browser through a localStorage lease
 */
export function useSharedPoll({
  key,
  enabled,
  baseMs,
  poll,
}: SharedPollOptions): SharedPollState {
  const [stalled, setStalled] = useState(false)
  const pollRef = useRef(poll)
  pollRef.current = poll
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const failuresRef = useRef(0)
  const baseRef = useRef(baseMs)
  const generationRef = useRef(0)
  const retryRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    baseRef.current = baseMs
  }, [baseMs])

  useEffect(() => {
    if (!enabled) {
      setStalled(false)
      return
    }
    const generation = ++generationRef.current
    failuresRef.current = 0
    setStalled(false)

    function clearTimer() {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    function schedule(delay: number) {
      clearTimer()
      if (generation !== generationRef.current) return
      timerRef.current = setTimeout(() => void runPoll(), delay)
    }

    function scheduleNextNormal() {
      acquirePollLock(key, undefined, Date.now(), Math.max(baseRef.current * 3, 30_000))
      schedule(jitteredDelay(baseRef.current))
    }

    async function runPoll() {
      if (generation !== generationRef.current) return
      if (typeof document !== 'undefined' && document.hidden) {
        schedule(baseRef.current)
        return
      }
      if (!isPollLeader(key) && !acquirePollLock(key, undefined, Date.now(), Math.max(baseRef.current * 3, 30_000))) {
        // Another tab owns the poller. Check back later without making requests.
        schedule(jitteredDelay(baseRef.current))
        return
      }
      acquirePollLock(key, undefined, Date.now(), Math.max(baseRef.current * 3, 30_000))
      try {
        const nextBase = await pollRef.current()
        if (generation !== generationRef.current) return
        if (typeof nextBase === 'number' && nextBase > 0) baseRef.current = nextBase
        failuresRef.current = 0
        setStalled(false)
        scheduleNextNormal()
      } catch (error) {
        if (generation !== generationRef.current) return
        failuresRef.current += 1
        if (failuresRef.current >= POLL_MAX_FAILURES) {
          setStalled(true)
          clearTimer()
          return
        }
        let delay = backoffDelay(baseRef.current, failuresRef.current)
        if (error instanceof ApiError) {
          if (error.status === 429 || error.status === 503) {
            const retryAfter = error.retryAfterMs
            if (typeof retryAfter === 'number' && retryAfter >= 0) {
              delay = Math.max(delay, Math.min(retryAfter, 30_000))
            }
          }
        }
        clearTimer()
        timerRef.current = setTimeout(() => void runPoll(), delay)
      }
    }

    function retry() {
      failuresRef.current = 0
      setStalled(false)
      clearTimer()
      void runPoll()
    }
    retryRef.current = retry

    function handleVisibility() {
      if (generation !== generationRef.current) return
      if (document.hidden) {
        clearTimer()
        return
      }
      if (isPollLeader(key) || acquirePollLock(key, undefined, Date.now(), Math.max(baseRef.current * 3, 30_000))) {
        clearTimer()
        void runPoll()
      } else {
        schedule(jitteredDelay(baseRef.current))
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)
    if (typeof document === 'undefined' || !document.hidden) {
      if (acquirePollLock(key, undefined, Date.now(), Math.max(baseRef.current * 3, 30_000))) {
        void runPoll()
      } else {
        schedule(jitteredDelay(baseRef.current))
      }
    }

    return () => {
      generationRef.current += 1
      clearTimer()
      document.removeEventListener('visibilitychange', handleVisibility)
      releasePollLock(key)
    }
  }, [enabled, key])

  const retry = useCallback(() => retryRef.current(), [])
  return { stalled, retry }
}
