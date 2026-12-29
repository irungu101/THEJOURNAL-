/** Display a 10 character short code grouped as K7M2P-9XQ4R. */
export function formatShortCode(value?: string | null): string {
  const clean = String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (clean.length === 10) return `${clean.slice(0, 5)}-${clean.slice(5)}`
  return String(value || '').trim()
}
