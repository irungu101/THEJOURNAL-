const INTERNAL_BASE = 'https://journal.invalid'
type AuthPath = '/login' | '/register' | '/forgot-password'

export function getSafeReturnPath(
  candidate: string | null | undefined,
): string | null {
  if (
    !candidate ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    candidate.includes('\\') ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(candidate)
  ) {
    return null
  }

  try {
    const url = new URL(candidate, INTERNAL_BASE)
    const path = url.pathname.toLowerCase()
    if (
      url.origin !== INTERNAL_BASE ||
      path.startsWith('/javascript:') ||
      path.startsWith('/data:') ||
      ['/login', '/register', '/forgot-password'].includes(url.pathname)
    ) {
      return null
    }
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}

export function getAuthPath(
  path: AuthPath,
  returnTo: string | null,
): string {
  const safeReturnPath = getSafeReturnPath(returnTo)
  return safeReturnPath
    ? `${path}?next=${encodeURIComponent(safeReturnPath)}`
    : path
}
