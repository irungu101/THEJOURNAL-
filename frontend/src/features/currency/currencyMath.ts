/** Convert a KES amount into an estimated USD amount, rounded to 2 decimals. */
export function kesToUsd(
  kes: string | number | null | undefined,
  rateKes: string | number | null | undefined,
  markupPercent: string | number | null | undefined,
): number {
  const amount = Number(kes)
  const rate = Number(rateKes)
  const markup = Number(markupPercent)
  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    !Number.isFinite(rate) ||
    rate <= 0 ||
    !Number.isFinite(markup) ||
    markup < 0
  ) {
    return NaN
  }
  const raw = (amount / rate) * (1 + markup / 100)
  return Math.round((raw + Number.EPSILON) * 100) / 100
}

/** Format an estimated USD amount as "$0.09". */
export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return ''
  return `$${amount.toFixed(2)}`
}

/** Format whole Kenyan shillings as "KES 1,500". */
export function formatKesWhole(value: string | number | null | undefined): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'KES 0'
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`
}
