const KENYAN_PHONE = /^(?:\+?254|0)(7|1)\d{8}$/

export function isValidKenyanPhone(value: string): boolean {
  const cleaned = value.replace(/[\s\-()]/g, '').trim()
  return KENYAN_PHONE.test(cleaned)
}

/** Normalize a Kenyan number to +2547XXXXXXXX or +2541XXXXXXXX. */
export function normalizeKenyanPhone(value: string): string | null {
  const cleaned = value.replace(/[\s\-()]/g, '').trim()
  if (!KENYAN_PHONE.test(cleaned)) return null
  return `+254${cleaned.slice(-9)}`
}

/** MSISDN digits for wa.me links, without the plus sign. */
export function whatsappNumber(phone: string): string {
  const normalized = normalizeKenyanPhone(phone)
  return normalized ? normalized.slice(1) : phone.replace(/\D/g, '')
}
