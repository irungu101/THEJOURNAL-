import { ArrowLeft, CheckCircle2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CopyCodeButton from '../components/common/CopyCodeButton'
import DownloadMenu from '../components/common/DownloadMenu'
import { ApiError } from '../features/auth/apiClient'
import { ShopStatusTracker } from '../features/cart/ShopStatusTracker'
import { shopApi } from '../features/cart/shopApi'
import type { PublicShopSettings, ShopOrder } from '../features/cart/shopApi'
import { usePageMeta } from '../hooks/usePageMeta'
import { formatShortCode } from '../lib/codes'
import { formatKes } from '../lib/money'
import Money from '../components/common/Money'
import './ShopPages.css'
import './VerificationPages.css'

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
  const [showPass, setShowPass] = useState(false)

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
        if (active) {
          setError(caught instanceof ApiError ? caught.message : 'This order could not be loaded.')
        }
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
      <div className="shop-page">
        <p role="status">Loading your order receipt…</p>
      </div>
    )
  }

  if (error || !order) {
    return (
      <div className="shop-page">
        <div className="shop-empty" role="alert">
          <h1>Order unavailable</h1>
          <p>{error || 'Order not found.'}</p>
          <Link className="button button-outline" to="/account?tab=orders">
            Back to my orders
          </Link>
        </div>
      </div>
    )
  }

  const confirmationTime =
    settings?.confirmation_time_message?.trim() || 'within 1 to 2 hours'
  const fulfilmentLabel =
    order.fulfilment_method === 'COLLECTION' ? 'pickup' : 'delivery'
  const paid = order.status !== 'PENDING' && order.status !== 'CANCELLED'
  const passCode = order.short_code_display || formatShortCode(order.short_code || order.collection_code)
  const downloadItems = [
    ...(paid ? [{ label: 'Pass (PDF)', href: `/api/v1/orders/${order.id}/pass-pdf/` }] : []),
    ...((order.payment_reference || order.order_number)
      ? [
          {
            label: 'Receipt (PDF)',
            href: `/api/v1/receipts/${encodeURIComponent(
              order.payment_reference || order.order_number,
            )}/pdf/`,
          },
        ]
      : []),
  ]

  return (
    <div className="shop-page receipt-page">
      <Link className="receipt-back" to="/account?tab=orders">
        <ArrowLeft size={15} aria-hidden="true" /> My orders
      </Link>

      {paid ? (
        <header className="receipt-thanks">
          <span className="receipt-thanks-icon" aria-hidden="true">
            <CheckCircle2 size={26} />
          </span>
          <span className="eyebrow">Order {order.order_number}</span>
          <h1>Thank you, {order.customer_name}! We received your payment.</h1>
          <p>
            You will receive a confirmation from us {confirmationTime}. We will
            contact you on {order.phone} about {fulfilmentLabel}.
          </p>
        </header>
      ) : (
        <header className="shop-page-header receipt-header">
          <span className="eyebrow">Order receipt</span>
          <h1>{order.order_number}</h1>
          <p>
            Status: <strong>{order.status === 'PENDING' ? 'Awaiting payment' : order.status_display}</strong>{' '}
            · Placed {formatDate(order.created_at)}
          </p>
        </header>
      )}

      {order.status === 'NEEDS_ATTENTION' && (
        <p className="shop-error" role="alert">
          This paid order needs attention. The owner will contact you directly to resolve it.
        </p>
      )}

      {paid && (
        <p className="receipt-meta">
          Order <strong>{order.order_number}</strong> · Placed {formatDate(order.created_at)}
        </p>
      )}

      {order.status !== 'CANCELLED' && <ShopStatusTracker order={order} />}

      <section className="receipt-card">
        <h2>Items</h2>
        <ul className="receipt-items">
          {order.items.map((item) => (
            <li key={item.id}>
              <span>
                {item.quantity} × {item.product_name}
                {item.variant_name ? ` (${item.variant_name})` : ''}
              </span>
              <strong>
                <Money amount={item.line_total} />
              </strong>
            </li>
          ))}
        </ul>
        <dl className="receipt-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>
              <Money amount={order.subtotal} />
            </dd>
          </div>
          {Number(order.delivery_fee) > 0 && (
            <div>
              <dt>Delivery</dt>
              <dd>
                <Money amount={order.delivery_fee} />
              </dd>
            </div>
          )}
          <div className="receipt-total">
            <dt>Total</dt>
            <dd>
              <Money amount={order.total} />
            </dd>
          </div>
          <div>
            <dt>Payment reference</dt>
            <dd>
              <code>{order.payment_reference || '—'}</code>
            </dd>
          </div>
          <div>
            <dt>Your details</dt>
            <dd>
              {order.customer_name} · {order.phone} · {order.email}
            </dd>
          </div>
        </dl>
      </section>

      {order.fulfilment_method === 'COLLECTION' ? (
        <section className="receipt-card receipt-collection receipt-pass">
          <div className="receipt-pass-head">
            <span className="receipt-pass-brand">
              <img alt="The Journal" className="receipt-pass-logo" height={28} src="/favicon.svg" width={28} />
              <span>The Journal</span>
            </span>
            <span className="ticket-admit-strip">Pickup pass</span>
          </div>
          <h2>Pickup pass</h2>
          <p className="receipt-pass-meta">
            Order <strong>{order.order_number}</strong> ·{' '}
            {order.items.reduce((count, item) => count + item.quantity, 0)} item
            {order.items.reduce((count, item) => count + item.quantity, 0) === 1 ? '' : 's'}
          </p>
          {order.collection_code && (
            <p className="receipt-code-label">Collection code</p>
          )}
          {order.collection_code && (
            <div className="receipt-code-row">
              <p className="receipt-code">{passCode}</p>
              <CopyCodeButton code={passCode} />
            </div>
          )}
          {order.collection_code && paid && (
            <div className="receipt-qr-block receipt-qr-tile">
              <img
                alt="QR code for collection code"
                className="qr-image"
                height={220}
                src={
                  order.collection_qr_url ||
                  `/api/v1/verify/${encodeURIComponent(order.collection_code)}/qr/`
                }
                width={220}
              />
              <span className="receipt-code-label">Scan at pickup</span>
            </div>
          )}
          <p>Show this pass or your order number at pickup.</p>
          <p>
            <strong>Pickup point:</strong> {order.pickup_point_name || 'Pickup point'}
          </p>
          {(order.pickup_point_address || settings?.collection_address) && (
            <p>
              <strong>Address:</strong>{' '}
              {order.pickup_point_address || settings?.collection_address}
            </p>
          )}
          {(order.pickup_point_hours || settings?.collection_hours) && (
            <p>
              <strong>Hours:</strong> {order.pickup_point_hours || settings?.collection_hours}
            </p>
          )}
          {settings?.instructions && <p>{settings.instructions}</p>}
        </section>
      ) : (
        <section className="receipt-card receipt-pass">
          <div className="receipt-pass-head">
            <span className="receipt-pass-brand">
              <img alt="The Journal" className="receipt-pass-logo" height={28} src="/favicon.svg" width={28} />
              <span>The Journal</span>
            </span>
            <span className="ticket-admit-strip">Delivery pass</span>
          </div>
          <h2>Delivery pass</h2>
          <p className="receipt-pass-meta">
            Order <strong>{order.order_number}</strong> ·{' '}
            {order.items.reduce((count, item) => count + item.quantity, 0)} item
            {order.items.reduce((count, item) => count + item.quantity, 0) === 1 ? '' : 's'}
          </p>
          {order.delivery_area_name && (
            <p>
              <strong>Area:</strong> {order.delivery_area_name}
              {order.delivery_area_fee ? ` · ${formatKes(order.delivery_area_fee)}` : ''}
              {order.delivery_area_estimated_time ? ` · ${order.delivery_area_estimated_time}` : ''}
            </p>
          )}
          <p>
            {[order.delivery_address, order.delivery_city, order.delivery_region]
              .filter(Boolean)
              .join(', ') || 'We will contact you to arrange delivery.'}
          </p>
          {order.collection_code && paid && (
            <div className="receipt-qr-block receipt-qr-tile">
              <img
                alt="QR code for delivery pass"
                className="qr-image"
                height={220}
                src={
                  order.collection_qr_url ||
                  `/api/v1/verify/${encodeURIComponent(order.collection_code)}/qr/`
                }
                width={220}
              />
              <div className="receipt-code-row">
                <p className="receipt-code">{passCode}</p>
                <CopyCodeButton code={passCode} />
              </div>
            </div>
          )}
          {settings?.instructions && <p>{settings.instructions}</p>}
        </section>
      )}

      {order.note && (
        <section className="receipt-card">
          <h2>Your note</h2>
          <p>{order.note}</p>
        </section>
      )}

      <div className="pass-actions-row receipt-actions">
        {order.collection_code && paid && (
          <button className="button button-primary" onClick={() => setShowPass(true)} type="button">
            Show pass
          </button>
        )}
        <DownloadMenu items={downloadItems} />
      </div>
      <div className="receipt-secondary-actions">
        <button
          className="text-link"
          disabled={resending}
          onClick={() => void handleResend()}
          type="button"
        >
          {resending ? 'Sending…' : 'Resend receipt'}
        </button>
      </div>
      {resendMessage && (
        <p role="status" className="receipt-message">
          {resendMessage}
        </p>
      )}

      {showPass && order.collection_code && (
        <div
          className="show-pass-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Show pass"
        >
          <button
            aria-label="Close"
            className="show-pass-close"
            onClick={() => setShowPass(false)}
            type="button"
          >
            <X size={24} aria-hidden="true" />
          </button>
          <div className="show-pass-card">
            <img alt="The Journal" className="show-pass-logo" height={36} src="/favicon.svg" width={36} />
            <p className="show-pass-title">
              {order.fulfilment_method === 'COLLECTION' ? 'Pickup pass' : 'Delivery pass'}
            </p>
            <img
              alt="QR code for collection code"
              className="show-pass-qr"
              src={
                order.collection_qr_url ||
                `/api/v1/verify/${encodeURIComponent(order.collection_code)}/qr/`
              }
            />
            <p className="show-pass-code">{passCode}</p>
            <CopyCodeButton code={passCode} />
            <p className="show-pass-tip">
              Raise your screen brightness for easier scanning.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

export default OrderReceiptPage
