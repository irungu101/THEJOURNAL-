import { ArrowLeft, Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { shopApi } from '../features/cart/shopApi'
import type { PublicShopSettings, ShopOrder } from '../features/cart/shopApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './ShopPages.css'

function formatKes(value: string | number) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'KES 0'
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`
}

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function OrderReceiptPage() {
  usePageMeta('Order receipt — The Journal', 'Your order details and collection code.')
  const { orderId } = useParams()
  const id = Number(orderId)
  const [order, setOrder] = useState<ShopOrder | null>(null)
  const [settings, setSettings] = useState<PublicShopSettings | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [resendMessage, setResendMessage] = useState('')
  const [resending, setResending] = useState(false)

  useEffect(() => {
    let active = true
    if (!Number.isFinite(id) || id < 1) {
      setError('Order not found.')
      setLoading(false)
      return
    }
    Promise.all([
      shopApi.getOrder(id),
      shopApi.getPublicSettings().catch(() => null),
    ])
      .then(([orderValue, settingsValue]) => {
        if (!active) return
        setOrder(orderValue)
        setSettings(settingsValue)
      })
      .catch((caught) => {
        if (active) setError(caught instanceof ApiError ? caught.message : 'This order could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [id])

  async function handleResend() {
    setResendMessage('')
    setResending(true)
    try {
      await shopApi.resendReceipt(id)
      setResendMessage('Receipt sent to your email.')
    } catch (caught) {
      setResendMessage(
        caught instanceof ApiError
          ? caught.message
          : 'We could not resend the receipt right now.',
      )
    } finally {
      setResending(false)
    }
  }

  if (loading) {
    return (
      <main className="shop-page">
        <p role="status">Loading your order receipt…</p>
      </main>
    )
  }

  if (error || !order) {
    return (
      <main className="shop-page">
        <div className="shop-empty" role="alert">
          <h1>Order unavailable</h1>
          <p>{error || 'Order not found.'}</p>
          <Link className="button button-outline" to="/account?tab=orders">
            Back to my orders
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="shop-page receipt-page">
      <Link className="receipt-back" to="/account?tab=orders">
        <ArrowLeft size={15} aria-hidden="true" /> My orders
      </Link>
      <header className="shop-page-header receipt-header">
        <span className="eyebrow">Order receipt</span>
        <h1>{order.order_number}</h1>
        <p>
          Status: <strong>{order.status_display}</strong> · Placed {formatDate(order.created_at)}
        </p>
      </header>

      {order.status === 'NEEDS_ATTENTION' && (
        <p className="shop-error" role="alert">
          This paid order needs attention. The owner will contact you directly to resolve it.
        </p>
      )}

      <section className="receipt-card">
        <h2>Items</h2>
        <ul className="receipt-items">
          {order.items.map((item) => (
            <li key={item.id}>
              <span>
                {item.quantity} × {item.product_name}
                {item.variant_name ? ` (${item.variant_name})` : ''}
              </span>
              <strong>{formatKes(item.line_total)}</strong>
            </li>
          ))}
        </ul>
        <dl className="receipt-totals">
          <div><dt>Subtotal</dt><dd>{formatKes(order.subtotal)}</dd></div>
          {Number(order.delivery_fee) > 0 && (
            <div><dt>Delivery</dt><dd>{formatKes(order.delivery_fee)}</dd></div>
          )}
          <div className="receipt-total"><dt>Total</dt><dd>{formatKes(order.total)}</dd></div>
          <div><dt>Payment reference</dt><dd><code>{order.payment_reference || '—'}</code></dd></div>
          <div><dt>Your details</dt><dd>{order.customer_name} · {order.phone} · {order.email}</dd></div>
        </dl>
      </section>

      {order.fulfilment_method === 'COLLECTION' ? (
        <section className="receipt-card receipt-collection">
          <h2>Collection</h2>
          {order.collection_code && (
            <p className="receipt-code-label">Collection code</p>
          )}
          {order.collection_code && <p className="receipt-code">{order.collection_code}</p>}
          <p>Show this code or your order number at collection.</p>
          {settings?.collection_address && <p><strong>Address:</strong> {settings.collection_address}</p>}
          {settings?.collection_hours && <p><strong>Hours:</strong> {settings.collection_hours}</p>}
          {settings?.instructions && <p>{settings.instructions}</p>}
        </section>
      ) : (
        <section className="receipt-card">
          <h2>Delivery</h2>
          <p>
            {[order.delivery_address, order.delivery_city, order.delivery_region]
              .filter(Boolean)
              .join(', ')}
          </p>
          {settings?.instructions && <p>{settings.instructions}</p>}
        </section>
      )}

      {order.note && (
        <section className="receipt-card">
          <h2>Your note</h2>
          <p>{order.note}</p>
        </section>
      )}

      <div className="receipt-actions">
        <button className="button button-outline" onClick={() => window.print()} type="button">
          <Printer size={15} aria-hidden="true" /> Print receipt
        </button>
        <button
          className="button button-primary"
          disabled={resending}
          onClick={() => void handleResend()}
          type="button"
        >
          {resending ? 'Sending…' : 'Resend receipt'}
        </button>
      </div>
      {resendMessage && <p role="status" className="receipt-message">{resendMessage}</p>}
    </main>
  )
}

export default OrderReceiptPage
