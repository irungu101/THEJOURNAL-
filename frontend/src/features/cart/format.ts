export function formatKes(value: string | number) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'KES 0'
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`
}
