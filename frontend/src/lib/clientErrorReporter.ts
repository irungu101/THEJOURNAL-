const MAX_PER_MINUTE = 3
const MAX_BODY_LENGTH = 4096
let sentAt: number[] = []

function clean(value: unknown, limit: number): string {
  return String(value ?? '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted]')
    .replace(/(?:\+?254|0)[17]\d{8}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit)
}

export function reportClientError(payload: {
  message: string
  source?: string
  line?: number
  column?: number
  stack?: string
}): void {
  try {
    const now = Date.now()
    sentAt = sentAt.filter((time) => now - time < 60_000)
    if (sentAt.length >= MAX_PER_MINUTE) return
    const body = JSON.stringify({
      message: clean(payload.message, 300) || 'Client error',
      source: clean(payload.source, 120),
      line: Number.isFinite(payload.line) ? payload.line : 0,
      column: Number.isFinite(payload.column) ? payload.column : 0,
      stack: clean(payload.stack, 800),
      path: typeof window !== 'undefined' ? window.location.pathname : '',
    })
    if (body.length > MAX_BODY_LENGTH) return
    sentAt.push(now)
    void fetch('/api/v1/client-errors/', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Error reporting must never break the page.
  }
}

export function installClientErrorReporting(): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onError = (event: ErrorEvent) => {
    reportClientError({
      message: event.message || 'Script error',
      source: event.filename,
      line: event.lineno,
      column: event.colno,
      stack: event.error instanceof Error ? event.error.stack : undefined,
    })
  }
  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason
    reportClientError({
      message:
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'Unhandled rejection',
      stack: reason instanceof Error ? reason.stack : undefined,
    })
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
