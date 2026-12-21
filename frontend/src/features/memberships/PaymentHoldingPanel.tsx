import { Check, Clock3, Copy } from 'lucide-react'
import { useState } from 'react'

export function PaymentHoldingPanel({
  reference,
  onCheckAgain,
  checking = false,
}: {
  reference: string
  onCheckAgain?: () => void
  checking?: boolean
}) {
  const [copied, setCopied] = useState(false)

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(reference)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <main className="membership-return-page">
      <section className="membership-return-panel" role="status">
        <Clock3 size={25} aria-hidden="true" />
        <h1>We are confirming your payment</h1>
        <p>
          We received your payment and are confirming it. Your access will be activated
          shortly. If it is not active in a few minutes, contact us with reference{' '}
          <strong>{reference}</strong>.
        </p>
        <div className="membership-return-reference">
          <code>{reference}</code>
          <button className="button button-outline" onClick={() => void copyReference()} type="button">
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy reference'}
          </button>
        </div>
        {onCheckAgain && (
          <button
            className="button button-primary"
            disabled={checking}
            onClick={onCheckAgain}
            type="button"
          >
            {checking ? 'Checking…' : 'Check again'}
          </button>
        )}
      </section>
    </main>
  )
}
