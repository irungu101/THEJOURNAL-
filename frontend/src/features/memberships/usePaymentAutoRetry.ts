import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../auth/apiClient'

const RETRY_DELAYS_MS = [1500, 2500, 4000, 6000, 8000, 8000]

function isTerminalError(error: unknown, terminalStatuses: number[]) {
  if (!(error instanceof ApiError)) return false
  return terminalStatuses.includes(error.status)
}

export function usePaymentAutoRetry({
  reference,
  readerId,
  verify,
  terminalStatuses,
}: {
  reference: string
  readerId: number | undefined
  verify: (reference: string) => Promise<{ status?: string } | undefined>
  terminalStatuses: number[]
}) {
  const [exhausted, setExhausted] = useState(false)
  const [checking, setChecking] = useState(false)
  const started = useRef<string | null>(null)
  const terminalKey = terminalStatuses.join(',')

  useEffect(() => {
    if (readerId === undefined || !reference) return
    const key = `${readerId}:${reference}`
    if (started.current === key) return
    started.current = key
    let cancelled = false
    setExhausted(false)

    const wait = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms))

    async function run() {
      try {
        const first = await verify(reference)
        if (cancelled) return
        if (first?.status === 'successful') return
      } catch (error) {
        if (cancelled) return
        const statuses = terminalKey.split(',').map(Number)
        if (isTerminalError(error, statuses)) return
      }
      for (const delay of RETRY_DELAYS_MS) {
        await wait(delay)
        if (cancelled) return
        try {
          const result = await verify(reference)
          if (cancelled) return
          if (result?.status === 'successful') return
        } catch (error) {
          if (cancelled) return
          const statuses = terminalKey.split(',').map(Number)
          if (isTerminalError(error, statuses)) return
        }
      }
      if (!cancelled) setExhausted(true)
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [readerId, reference, verify, terminalKey])

  async function checkAgain() {
    if (!reference || readerId === undefined) return
    setExhausted(false)
    setChecking(true)
    try {
      const result = await verify(reference)
      if (result?.status !== 'successful') setExhausted(true)
    } catch (error) {
      const statuses = terminalKey.split(',').map(Number)
      if (!isTerminalError(error, statuses)) setExhausted(true)
    } finally {
      setChecking(false)
    }
  }

  return { exhausted, checking, checkAgain }
}
