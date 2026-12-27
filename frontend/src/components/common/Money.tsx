import type { ElementType } from 'react'
import { useCurrency } from '../../features/currency/CurrencyContext'
import {
  formatKesWhole,
  formatUsd,
  kesToUsd,
} from '../../features/currency/currencyMath'
import '../../features/currency/currency.css'

interface MoneyProps {
  amount: string | number | null | undefined
  currency?: string | null
  className?: string
  showEstimate?: boolean
  as?: ElementType
}

function formatOtherCurrency(amount: number, code: string): string {
  if (!Number.isFinite(amount)) return `${code} 0`
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${code} ${amount.toFixed(2)}`
  }
}

export function Money({
  amount,
  currency = 'KES',
  className = '',
  showEstimate = true,
  as: Tag = 'span',
}: MoneyProps) {
  const { currency: mode, usdDisplayEnabled, usdRateKes, usdMarkupPercent } = useCurrency()
  const code = (currency || 'KES').trim().toUpperCase() || 'KES'
  const numeric = Number(amount)
  const baseClass = className ? `money ${className}` : 'money'

  if (code !== 'KES' || !Number.isFinite(numeric)) {
    return (
      <Tag className={baseClass}>
        <span className="money-main">
          {code === 'KES' ? formatKesWhole(amount) : formatOtherCurrency(numeric, code)}
        </span>
      </Tag>
    )
  }

  const kesText = formatKesWhole(numeric)
  const usdAmount = kesToUsd(numeric, usdRateKes, usdMarkupPercent)
  const showUsd = usdDisplayEnabled && Number.isFinite(usdAmount) && numeric > 0
  const main = mode === 'USD' && showUsd ? formatUsd(usdAmount) : kesText
  const secondary = mode === 'USD' && showUsd ? kesText : `≈ ${formatUsd(usdAmount)}`

  return (
    <Tag className={baseClass}>
      <span className="money-main">{main}</span>
      {showEstimate && showUsd && (
        <span className="money-estimate">{secondary}</span>
      )}
    </Tag>
  )
}

export default Money
