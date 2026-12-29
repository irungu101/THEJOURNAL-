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

interface UsdEstimateProps {
  amount: string | number | null | undefined
  currency?: string | null
  className?: string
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

/** Small muted USD estimate shown under a KES figure (when USD display is on). */
export function UsdEstimate({
  amount,
  currency = 'KES',
  className = '',
}: UsdEstimateProps) {
  const { usdDisplayEnabled, usdRateKes, usdMarkupPercent } = useCurrency()
  const code = (currency || 'KES').trim().toUpperCase() || 'KES'
  const numeric = Number(amount)
  if (code !== 'KES' || !usdDisplayEnabled || !Number.isFinite(numeric) || numeric <= 0) {
    return null
  }
  const usdAmount = kesToUsd(numeric, usdRateKes, usdMarkupPercent)
  if (!Number.isFinite(usdAmount)) return null
  return (
    <span className={className ? `money-estimate ${className}` : 'money-estimate'}>
      ≈ {formatUsd(usdAmount)}
    </span>
  )
}

export function Money({
  amount,
  currency = 'KES',
  className = '',
  showEstimate = true,
  as: Tag = 'span',
}: MoneyProps) {
  const { usdDisplayEnabled, usdRateKes, usdMarkupPercent } = useCurrency()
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

  if (numeric === 0) {
    return (
      <Tag className={baseClass}>
        <span className="money-main">Free</span>
      </Tag>
    )
  }

  const kesText = formatKesWhole(numeric)
  const usdAmount = kesToUsd(numeric, usdRateKes, usdMarkupPercent)
  const showUsd = usdDisplayEnabled && Number.isFinite(usdAmount) && numeric > 0

  return (
    <Tag className={baseClass}>
      <span className="money-main">{kesText}</span>
      {showEstimate && showUsd && (
        <span className="money-estimate">≈ {formatUsd(usdAmount)}</span>
      )}
    </Tag>
  )
}

export default Money
