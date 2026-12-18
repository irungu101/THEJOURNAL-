export function formatMembershipDate(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date)
}

export function formatMembershipAmount(value: string, currency: string) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return `${currency} ${value}`
  const code = (currency || 'KES').toUpperCase()
  if (code === 'KES') {
    return `KES ${Math.round(amount).toLocaleString('en-KE')}`
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${code} ${amount}`
  }
}

export function membershipStatusLabel(value: string) {
  return value.toLowerCase().replaceAll('_', ' ')
}

export function membershipReaderLabel(displayName: string, email: string) {
  return displayName.trim() || email
}
