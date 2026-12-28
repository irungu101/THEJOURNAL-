import { ArrowLeft, LoaderCircle, Mail, MessageCircle, Phone } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, FormField, Textarea } from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { StudioShopTabs } from '../features/cart/StudioShopTabs'
import { buildOrderContactLinks } from '../features/cart/contactLinks'
import { ShopStatusTracker } from '../features/cart/ShopStatusTracker'
import { shopApi } from '../features/cart/shopApi'
import type { ShopOrder } from '../features/cart/shopApi'
import { formatKes } from '../lib/money'
import { formatOrderTime, studioOrderStatusLabel } from './StudioShopOrdersPage'
import './StudioShop.css'

function StudioShopOrderDetailPage() {
  const { orderId } = useParams()
  const id = Number(orderId)
  const [order, setOrder] = useState<ShopOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [message, setMessage] = useState('')
  const [ownerNote, setOwnerNote] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [pendingStatus, setPendingStatus] = useState('')

  const loadOrder = useCallback(async () => {
    if (!Number.isFinite(id) || id < 1) {
      setError('Order not found.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await shopApi.getStudioOrder(id)
      setOrder(data)
      setOwnerNote(data.owner_note ?? '')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'This order could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadOrder()
  }, [loadOrder])

  async function handleTransition(nextStatus: string, success: string) {
    if (!order) return
    setActionError('')
    setMessage('')
    setPendingStatus(nextStatus)
    try {
      const updated = await shopApi.transitionStudioOrder(order.id, nextStatus)
      setOrder(updated)
      setMessage(success)
    } catch (caught) {
      setActionError(
        caught instanceof ApiError
          ? caught.message
          : 'The order could not be updated right now.',
      )
    } finally {
      setPendingStatus('')
    }
  }

  async function handleSaveNote() {
    if (!order) return
    setActionError('')
    setMessage('')
    setSavingNote(true)
    try {
      const updated = await shopApi.updateStudioOrderNote(order.id, ownerNote.trim())
      setOrder(updated)
      setOwnerNote(updated.owner_note ?? '')
      setMessage('Private note saved.')
    } catch (caught) {
      setActionError(
        caught instanceof ApiError ? caught.message : 'The note could not be saved right now.',
      )
    } finally {
      setSavingNote(false)
    }
  }

  if (loading) {
    return (
      <section className="studio-section-page studio-shop-page">
        <StudioShopTabs />
        <div className="studio-shop-state" role="status">
          <LoaderCircle aria-hidden="true" className="studio-spin" size={20} /> Loading order…
        </div>
      </section>
    )
  }

  if (error || !order) {
    return (
      <section className="studio-section-page studio-shop-page">
        <StudioShopTabs />
        <div className="studio-shop-state is-error" role="alert">
          <p>{error || 'Order not found.'}</p>
          <Link className="studio-secondary-action" to="/studio/shop">
            Back to orders
          </Link>
        </div>
      </section>
    )
  }

  const links = buildOrderContactLinks(order)
  const address = [order.delivery_address, order.delivery_city, order.delivery_region]
    .filter(Boolean)
    .join(', ')

  return (
    <section className="studio-section-page studio-shop-page" aria-labelledby="studio-order-title">
      <Link className="studio-back-link" to="/studio/shop">
        <ArrowLeft aria-hidden="true" size={15} /> Orders received
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Order detail</span>
        <h1 id="studio-order-title">{order.order_number}</h1>
        <p>
          <span className={`studio-shop-status is-${order.status.toLowerCase()}`}>
            {studioOrderStatusLabel(order)}
          </span>{' '}
          · Placed {formatOrderTime(order.created_at)}
        </p>
      </header>

      <StudioShopTabs />

      <ShopStatusTracker order={order} />

      {message && (
        <p className="studio-form-success" role="status">
          {message}
        </p>
      )}
      {actionError && (
        <p className="studio-form-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="studio-shop-detail-grid">
        <section className="studio-shop-card">
          <h2>Buyer and fulfilment</h2>
          <dl className="studio-shop-detail-list">
            <div>
              <dt>Name</dt>
              <dd>{order.customer_name}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{order.phone}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{order.email}</dd>
            </div>
            <div>
              <dt>Method</dt>
              <dd>{order.fulfilment_method === 'COLLECTION' ? 'Pick up' : 'Delivery'}</dd>
            </div>
            {order.fulfilment_method === 'COLLECTION' && (
              <div>
                <dt>Pickup point</dt>
                <dd>
                  {order.pickup_point_name || 'Pickup point'}
                  {order.pickup_point_address ? ` · ${order.pickup_point_address}` : ''}
                  {order.pickup_point_hours ? ` · ${order.pickup_point_hours}` : ''}
                </dd>
              </div>
            )}
            {order.fulfilment_method === 'DELIVERY' && order.delivery_area_name && (
              <div>
                <dt>Delivery area</dt>
                <dd>
                  {order.delivery_area_name}
                  {order.delivery_area_fee ? ` · ${formatKes(order.delivery_area_fee)}` : ''}
                </dd>
              </div>
            )}
            {address && (
              <div>
                <dt>Address</dt>
                <dd>{address}</dd>
              </div>
            )}
            {order.note && (
              <div>
                <dt>Buyer note</dt>
                <dd>{order.note}</dd>
              </div>
            )}
            <div>
              <dt>Collection code</dt>
              <dd>
                <code>{order.collection_code}</code>
              </dd>
            </div>
            <div>
              <dt>Payment reference</dt>
              <dd>
                <code>{order.payment_reference || '—'}</code>
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{studioOrderStatusLabel(order)}</dd>
            </div>
            {order.status_note && (
              <div>
                <dt>Status note</dt>
                <dd>{order.status_note}</dd>
              </div>
            )}
          </dl>

          <div className="studio-shop-contact">
            <a className="studio-shop-contact-button" href={links.call}>
              <Phone aria-hidden="true" size={16} /> Call
            </a>
            <a
              className="studio-shop-contact-button"
              href={links.whatsapp}
              rel="noreferrer"
              target="_blank"
            >
              <MessageCircle aria-hidden="true" size={16} /> WhatsApp
            </a>
            <a className="studio-shop-contact-button" href={links.email}>
              <Mail aria-hidden="true" size={16} /> Email
            </a>
          </div>
        </section>

        <section className="studio-shop-card">
          <h2>Items</h2>
          <ul className="studio-shop-items">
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
          <dl className="studio-shop-totals">
            <div>
              <dt>Subtotal</dt>
              <dd>{formatKes(order.subtotal)}</dd>
            </div>
            {Number(order.delivery_fee) > 0 && (
              <div>
                <dt>Delivery</dt>
                <dd>{formatKes(order.delivery_fee)}</dd>
              </div>
            )}
            <div className="is-total">
              <dt>Total</dt>
              <dd>{formatKes(order.total)}</dd>
            </div>
          </dl>

          <h2>Update order</h2>
          <div className="studio-shop-actions">
            {order.status === 'PAID' && (
              <Button
                loading={pendingStatus === 'CONFIRMED'}
                onClick={() => void handleTransition('CONFIRMED', 'Order confirmed. The buyer has been notified.')}
                type="button"
                variant="primary"
              >
                Confirm order
              </Button>
            )}
            {order.status === 'CONFIRMED' &&
              (order.fulfilment_method === 'COLLECTION' ? (
                <Button
                  loading={pendingStatus === 'READY'}
                  onClick={() => void handleTransition('READY', 'Order marked ready for pickup.')}
                  type="button"
                  variant="primary"
                >
                  Mark ready for pickup
                </Button>
              ) : (
                <Button
                  loading={pendingStatus === 'OUT_FOR_DELIVERY'}
                  onClick={() => void handleTransition('OUT_FOR_DELIVERY', 'Order marked out for delivery.')}
                  type="button"
                  variant="primary"
                >
                  Mark out for delivery
                </Button>
              ))}
            {order.status === 'READY' && order.fulfilment_method === 'COLLECTION' && (
              <Button
                loading={pendingStatus === 'COLLECTED'}
                onClick={() => void handleTransition('COLLECTED', 'Order collected.')}
                type="button"
                variant="primary"
              >
                Mark collected
              </Button>
            )}
            {order.status === 'READY' && order.fulfilment_method === 'DELIVERY' && (
              <Button
                loading={pendingStatus === 'DELIVERED'}
                onClick={() => void handleTransition('DELIVERED', 'Order delivered.')}
                type="button"
                variant="primary"
              >
                Mark delivered
              </Button>
            )}
            {order.status === 'OUT_FOR_DELIVERY' && (
              <Button
                loading={pendingStatus === 'DELIVERED'}
                onClick={() => void handleTransition('DELIVERED', 'Order completed.')}
                type="button"
                variant="primary"
              >
                Mark delivered
              </Button>
            )}
            {order.status === 'PENDING' && (
              <Button
                loading={pendingStatus === 'CANCELLED'}
                onClick={() => void handleTransition('CANCELLED', 'Unpaid order cancelled.')}
                type="button"
                variant="danger"
              >
                Cancel unpaid order
              </Button>
            )}
            {order.status === 'NEEDS_ATTENTION' && (
              <p className="studio-shop-note">
                This paid order needs attention. Contact the buyer directly to resolve it.
              </p>
            )}
            {['COLLECTED', 'DELIVERED', 'CANCELLED'].includes(order.status) && (
              <p className="studio-shop-note">This order is complete.</p>
            )}
          </div>
        </section>

        <section className="studio-shop-card studio-shop-owner-note">
          <h2>Private owner note</h2>
          <p className="studio-shop-note">
            Only you and your staff can see this note. The buyer never sees it.
          </p>
          <FormField label="Owner note">
            <Textarea
              onChange={(event) => setOwnerNote(event.target.value)}
              rows={4}
              value={ownerNote}
            />
          </FormField>
          <Button loading={savingNote} onClick={() => void handleSaveNote()} type="button" variant="secondary">
            Save note
          </Button>
          <a
            className="studio-secondary-action"
            href={shopApi.getPackingSlipUrl(order.id)}
            rel="noreferrer"
            target="_blank"
          >
            Print packing slip
          </a>
        </section>
      </div>
    </section>
  )
}

export default StudioShopOrderDetailPage
