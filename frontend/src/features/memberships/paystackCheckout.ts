export function getSafePaystackAuthorizationUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null

  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:'
      || url.hostname !== 'checkout.paystack.com'
      || (url.port !== '' && url.port !== '443')
      || url.username
      || url.password
    ) {
      return null
    }
    return url.href
  } catch {
    return null
  }
}

export function redirectToPaystack(authorizationUrl: string): void {
  window.location.assign(authorizationUrl)
}
