/** Format whole Kenyan shillings as "KES 1,500". Never shows decimals. */
export function formatKes(value: string | number | null | undefined): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'KES 0'
  const whole = Math.round(amount)
  return `KES ${whole.toLocaleString('en-KE')}`
}

/** Format money for display. Kenyan shillings are always whole shillings. */
export function formatMoney(
  value: string | number | null | undefined,
  currency?: string | null,
): string {
  const code = (currency || 'KES').trim().toUpperCase() || 'KES'
  if (code === 'KES') return formatKes(value)
  const amount = Number(value)
  if (!Number.isFinite(amount)) return `${code} ${value ?? ''}`.trim()
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
    }).format(amount)
  } catch {
    return `${code} ${amount.toFixed(2)}`
  }
}
