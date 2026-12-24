import { CheckCircle2, Search } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { StudioShopTabs } from '../features/cart/StudioShopTabs'
import { shopApi } from '../features/cart/shopApi'
import type { ShopOrder } from '../features/cart/shopApi'
import { formatKes } from '../lib/money'
import { formatOrderTime, studioOrderStatusLabel } from './StudioShopOrdersPage'
import './StudioShop.css'

function StudioCollectOrderPage() {
  const [code, setCode] = useState('')
  const [order, setOrder] = useState<ShopOrder | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [lookingUp, setLookingUp] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    setOrder(null)
    if (!code.trim()) {
      setError('Enter the collection code or order number.')
      return
    }
    setLookingUp(true)
    try {
      setOrder(await shopApi.lookupCollectOrder(code.trim()))
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'That order could not be found right now.',
      )
    } finally {
      setLookingUp(false)
    }
  }

  async function handleCollected() {
    if (!order) return
    setError('')
    setConfirming(true)
    try {
      const collected = await shopApi.collectOrder(order.collection_code)
      setOrder(collected)
      setMessage(`Order ${collected.order_number} marked as collected.`)
      setCode('')
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'The order could not be collected right now.',
      )
    } finally {
      setConfirming(false)
    }
  }

  const canCollect =
    order && ['PAID', 'CONFIRMED', 'READY'].includes(order.status)

  return (
    <section className="studio-section-page studio-shop-page" aria-labelledby="studio-collect-title">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Shop</span>
        <h1 id="studio-collect-title">Collect order</h1>
        <p>Enter the buyer&apos;s collection code or order number, check the order, then confirm handover.</p>
      </header>

      <StudioShopTabs />

      <section className="studio-shop-card">
        <form className="studio-shop-collect-form" onSubmit={(event) => void handleLookup(event)}>
          <FormField label="Collection code or order number">
            <Input
              aria-label="Collection code or order number"
              onChange={(event) => setCode(event.target.value)}
              placeholder="ABCD1234 or JNL-2026-0001"
              value={code}
            />
          </FormField>
          <Button loading={lookingUp} type="submit" variant="primary">
            <Search aria-hidden="true" size={15} /> Find order
          </Button>
        </form>
        {message && (
          <p className="studio-form-success" role="status">
            <CheckCircle2 aria-hidden="true" size={15} /> {message}
          </p>
        )}
        {error && (
          <p className="studio-form-error" role="alert">
            {error}
          </p>
        )}
      </section>

      {order && (
        <section className="studio-shop-card" aria-labelledby="collect-order-card-title">
          <h2 id="collect-order-card-title">Order {order.order_number}</h2>
          <dl className="studio-shop-detail-list">
            <div>
              <dt>Status</dt>
              <dd>
                <span className={`studio-shop-status is-${order.status.toLowerCase()}`}>
                  {studioOrderStatusLabel(order)}
                </span>
              </dd>
            </div>
            <div>
              <dt>Buyer</dt>
              <dd>{order.customer_name} · {order.phone}</dd>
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
                <dd>{order.delivery_area_name}</dd>
              </div>
            )}
            <div>
              <dt>Placed</dt>
              <dd>{formatOrderTime(order.created_at)}</dd>
            </div>
            <div>
              <dt>Items</dt>
              <dd>
                {order.items.map((item) => `${item.quantity} × ${item.product_name}`).join(', ')}
              </dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{formatKes(order.total)}</dd>
            </div>
          </dl>
          <div className="studio-shop-actions">
            {canCollect ? (
              <Button
                loading={confirming}
                onClick={() => void handleCollected()}
                type="button"
                variant="primary"
              >
                Confirm collected
              </Button>
            ) : (
              <p className="studio-shop-note">
                {['COLLECTED', 'DELIVERED'].includes(order.status)
                  ? 'This order has already been completed.'
                  : `This order is ${studioOrderStatusLabel(order).toLowerCase()} and cannot be handed over yet.`}
              </p>
            )}
            <Link className="studio-secondary-action" to={`/studio/shop/orders/${order.id}`}>
              Open order
            </Link>
          </div>
        </section>
      )}
    </section>
  )
}

export default StudioCollectOrderPage
