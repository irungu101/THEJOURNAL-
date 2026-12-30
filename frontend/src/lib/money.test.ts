import { describe, expect, it } from 'vitest'
import { formatKes, formatMoney } from './money'

describe('formatKes', () => {
  it('uses whole shillings with thousands separators', () => {
    expect(formatKes(15)).toBe('KES 15')
    expect(formatKes(1500)).toBe('KES 1,500')
    expect(formatKes('5000')).toBe('KES 5,000')
    expect(formatKes(1250000)).toBe('KES 1,250,000')
    expect(formatMoney(5000, 'KES')).toBe('KES 5,000')
    expect(formatKes(19.6)).toBe('KES 20')
    expect(formatKes(null)).toBe('KES 0')
  })
})
