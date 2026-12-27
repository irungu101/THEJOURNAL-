import { useCurrency } from '../../features/currency/CurrencyContext'
import type { CurrencyMode } from '../../features/currency/CurrencyContext'
import '../../features/currency/currency.css'

interface CurrencySwitcherProps {
  className?: string
  showLabel?: boolean
}

function CurrencySwitcher({ className = '', showLabel = false }: CurrencySwitcherProps) {
  const { currency, setCurrency, usdDisplayEnabled } = useCurrency()
  if (!usdDisplayEnabled) return null
  const wrapperClass = className ? `currency-switcher ${className}` : 'currency-switcher'

  if (showLabel) {
    return (
      <label className={wrapperClass}>
        <span>Display currency</span>
        <select
          aria-label="Display currency"
          onChange={(event) => setCurrency(event.target.value as CurrencyMode)}
          value={currency}
        >
          <option value="KES">KES</option>
          <option value="USD">USD</option>
        </select>
      </label>
    )
  }

  return (
    <span className={wrapperClass}>
      <select
        aria-label="Display currency"
        onChange={(event) => setCurrency(event.target.value as CurrencyMode)}
        value={currency}
      >
        <option value="KES">KES</option>
        <option value="USD">USD</option>
      </select>
    </span>
  )
}

export default CurrencySwitcher
