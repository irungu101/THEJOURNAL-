/** Format whole Kenyan shillings as "KES 1,500". Never shows decimals. */
export function formatKes(value: string | number | null | undefined): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'KES 0'
  const whole = Math.round(amount)
  return `KES ${whole.toLocaleString('en-KE')}`
}
