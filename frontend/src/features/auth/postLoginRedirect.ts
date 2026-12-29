import { getSafeReturnPath } from './returnPath'
import type { ReaderProfile } from './authTypes'

export const LOGIN_INTENT_KEY = 'journal:login-intent'
export const LOGIN_INTENT_TTL_MS = 30 * 60 * 1000

export interface LoginIntent {
  path: string
  reason: string
  expiresAt: number
}

type RoleUser = Pick<ReaderProfile, 'isPublicationManager' | 'isPlatformOwner'> | null | undefined

function sessionStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** Store where to go after login for an action that needs a session. */
export function rememberLoginIntent(
  path: string | null | undefined,
  reason: string,
  now: number = Date.now(),
): void {
  const safe = getSafeReturnPath(path)
  if (!safe) return
  const intent: LoginIntent = {
    path: safe,
    reason: reason || 'action',
    expiresAt: now + LOGIN_INTENT_TTL_MS,
  }
  try {
    sessionStore()?.setItem(LOGIN_INTENT_KEY, JSON.stringify(intent))
  } catch {
    // Storage can be blocked; the redirect still works from the login URL.
  }
}

/** Read the stored intent without clearing it. Invalid or expired entries are removed. */
export function readLoginIntent(now: number = Date.now()): LoginIntent | null {
  try {
    const raw = sessionStore()?.getItem(LOGIN_INTENT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LoginIntent>
    const safe = getSafeReturnPath(parsed.path)
    if (
      !safe ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt) ||
      parsed.expiresAt <= now
    ) {
      clearLoginIntent()
      return null
    }
    return {
      path: safe,
      reason: typeof parsed.reason === 'string' && parsed.reason ? parsed.reason : 'action',
      expiresAt: parsed.expiresAt,
    }
  } catch {
    clearLoginIntent()
    return null
  }
}

export function clearLoginIntent(): void {
  try {
    sessionStore()?.removeItem(LOGIN_INTENT_KEY)
  } catch {
    // Ignore unavailable storage.
  }
}

/** The default home for a user: Studio for the owner and staff, /account for readers. */
export function roleHome(user: RoleUser): string {
  return user && (user.isPublicationManager || user.isPlatformOwner) ? '/studio' : '/account'
}

/**
 * Pick the destination after login (and after the username step):
 * a safe explicit next path, then a valid stored intent, then the role home.
 * The stored intent is cleared once consumed.
 */
export function postLoginDestination(
  user: RoleUser,
  explicitNext?: string | null,
  now: number = Date.now(),
): string {
  const explicit = getSafeReturnPath(explicitNext)
  const intent = readLoginIntent(now)
  const destination = explicit ?? intent?.path ?? roleHome(user)
  clearLoginIntent()
  return destination
}
