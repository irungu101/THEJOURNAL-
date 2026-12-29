export const POLL_MAX_FAILURES = 5
export const POLL_JITTER = 0.2

/** Spread a base interval by ±20 percent so tabs do not poll in lockstep. */
export function jitteredDelay(baseMs: number, random: number = Math.random()): number {
  const r = Math.min(1, Math.max(0, random))
  const factor = 1 - POLL_JITTER + r * POLL_JITTER * 2
  return Math.round(baseMs * factor)
}

/** Exponential backoff after consecutive failures, with jitter. */
export function backoffDelay(
  baseMs: number,
  failures: number,
  random: number = Math.random(),
): number {
  const exponent = Math.max(0, Math.min(failures, POLL_MAX_FAILURES))
  const factor = 2 ** exponent
  const cap = 5 * 60 * 1000
  return Math.min(cap, jitteredDelay(baseMs * factor, random))
}

/** Parse a Retry-After header (seconds or HTTP date) into milliseconds. */
export function parseRetryAfterMs(
  value: string | null | undefined,
  now: number = Date.now(),
): number | null {
  if (!value) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.max(0, Math.round(Number(trimmed) * 1000))
  }
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return null
  return Math.max(0, date - now)
}

interface PollLock {
  id: string
  expiresAt: number
}

const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export function pollTabId(): string {
  return TAB_ID
}

function lockKey(key: string): string {
  return `journal:poller:${key}`
}

const memoryStore = new Map<string, string>()

type LockStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function storage(): LockStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    // Fall through to the in-memory store.
  }
  return {
    getItem: (key) => memoryStore.get(key) ?? null,
    setItem: (key, value) => {
      memoryStore.set(key, value)
    },
    removeItem: (key) => {
      memoryStore.delete(key)
    },
  }
}

export function resetPollStorageForTests(): void {
  memoryStore.clear()
}

/**
 * Try to become the polling tab for this browser. Uses a localStorage lease so
 * only one tab runs network polls for a shared key. Falls back to true when
 * storage is unavailable.
 */
export function acquirePollLock(
  key: string,
  tabId: string = TAB_ID,
  now: number = Date.now(),
  leaseMs: number = 30_000,
): boolean {
  const store = storage()
  if (!store) return true
  try {
    const raw = store.getItem(lockKey(key))
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PollLock>
      if (
        parsed.id &&
        parsed.id !== tabId &&
        typeof parsed.expiresAt === 'number' &&
        parsed.expiresAt > now
      ) {
        return false
      }
    }
    store.setItem(lockKey(key), JSON.stringify({ id: tabId, expiresAt: now + leaseMs }))
    return true
  } catch {
    return true
  }
}

export function releasePollLock(key: string, tabId: string = TAB_ID): void {
  const store = storage()
  if (!store) return
  try {
    const raw = store.getItem(lockKey(key))
    if (!raw) return
    const parsed = JSON.parse(raw) as Partial<PollLock>
    if (parsed.id === tabId) store.removeItem(lockKey(key))
  } catch {
    // Ignore unavailable storage.
  }
}

export function isPollLeader(key: string, tabId: string = TAB_ID): boolean {
  const store = storage()
  if (!store) return true
  try {
    const raw = store.getItem(lockKey(key))
    if (!raw) return false
    const parsed = JSON.parse(raw) as Partial<PollLock>
    return parsed.id === tabId && typeof parsed.expiresAt === 'number'
  } catch {
    return true
  }
}
