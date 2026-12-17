export function getPaymentReference(search: string): string | null {
  const params = new URLSearchParams(search)
  const reference = params.get('reference')
  const transactionReference = params.get('trxref')
  if (
    reference
    && transactionReference
    && reference !== transactionReference
  ) {
    return null
  }

  const candidate = reference || transactionReference
  return candidate && /^[A-Za-z0-9._=-]{1,100}$/.test(candidate)
    ? candidate
    : null
}
