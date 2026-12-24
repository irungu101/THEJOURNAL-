import { Check, LoaderCircle, RefreshCw, Search, ShoppingBag } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, FormField, Select } from '../components/ui/StudioForm'
import { StudioShopTabs } from '../features/cart/StudioShopTabs'
import { shopApi } from '../features/cart/shopApi'
import type { PickupPoint, ShopOrder, StudioShopSetup } from '../features/cart/shopApi'
import { ApiError } from '../features/auth/apiClient'
import { formatKes } from '../lib/money'
import './StudioShop.css'

const statusOptions = [
  { value: '', label: 'All statuses' },
  { value: 'PAID', label: 'New' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'READY', label: 'Ready for pickup' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { value: 'COLLECTED', label: 'Completed (collected)' },
  { value: 'DELIVERED', label: 'Completed (delivered)' },
  { value: 'NEEDS_ATTENTION', label: 'Needs attention' },
  { value: 'PENDING', label: 'Awaiting payment' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export function studioOrderStatusLabel(order: Pick<ShopOrder, 'status' | 'status_display'>): string {
  switch (order.status) {
    case 'PAID':
      return 'New'
    case 'CONFIRMED':
      return 'Confirmed'
    case 'READY':
      return 'Ready for pickup'
    case 'OUT_FOR_DELIVERY':
      return 'Out for delivery'
    case 'COLLECTED':
      return 'Completed (collected)'
    case 'DELIVERED':
      return 'Completed (delivered)'
    case 'NEEDS_ATTENTION':
      return 'Needs attention'
    case 'PENDING':
      return 'Awaiting payment'
    case 'CANCELLED':
      return 'Cancelled'
    default:
      return order.status_display || 'Order'
  }
}

export function formatOrderTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function StudioShopOrdersPage() {
  const [orders, setOrders] = useState<ShopOrder[]>([])
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [setup, setSetup] = useState<StudioShopSetup | null>(null)
  const [pickupPoints, setPickupPoints] = useState<PickupPoint[]>([])
  const [pickupPoint, setPickupPoint] = useState('')

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await shopApi.getStudioOrders({
        status,
        search: appliedSearch.trim() || undefined,
        pickupPoint: pickupPoint || undefined,
      })
      setOrders(data)
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Orders could not be loaded right now.',
      )
    } finally {
      setLoading(false)
    }
  }, [appliedSearch, pickupPoint, status])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  useEffect(() => {
    let active = true
    shopApi
      .getStudioSetup()
      .then((value) => {
        if (active) setSetup(value)
      })
      .catch(() => undefined)
    shopApi
      .getPickupPoints()
      .then((points) => {
        if (active) setPickupPoints(points.filter((point) => point.is_active))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedSearch(search)
  }

  return (
    <section className="studio-section-page studio-shop-page" aria-labelledby="studio-shop-title">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Shop</span>
        <h1 id="studio-shop-title">Orders received</h1>
        <p>
          Paid orders arrive here first. Confirm each order, then mark it ready
          for pickup or out for delivery.
        </p>
      </header>

      <StudioShopTabs />

      {setup && !setup.complete && (
        <section aria-labelledby="shop-setup-title" className="studio-shop-setup">
          <h2 id="shop-setup-title">Shop setup</h2>
          <ul>
            <li className={setup.has_pickup_point ? 'is-done' : ''}>
              <Link to="/studio/shop/settings">
                <span aria-hidden="true" className="studio-shop-setup-tick">
                  {setup.has_pickup_point ? <Check size={14} /> : null}
                </span>
                Add a pickup point
              </Link>
            </li>
            <li className={setup.has_product ? 'is-done' : ''}>
              <Link to="/studio/products/new">
                <span aria-hidden="true" className="studio-shop-setup-tick">
                  {setup.has_product ? <Check size={14} /> : null}
                </span>
                Add your first product
              </Link>
            </li>
            <li className={setup.shop_enabled ? 'is-done' : ''}>
              <Link to="/studio/settings">
                <span aria-hidden="true" className="studio-shop-setup-tick">
                  {setup.shop_enabled ? <Check size={14} /> : null}
                </span>
                Turn the shop on in Settings
              </Link>
            </li>
          </ul>
        </section>
      )}

      <div className="studio-shop-toolbar">
        <form className="studio-shop-search" onSubmit={handleSearch} role="search">
          <label className="studio-shop-search-field">
            <span className="sr-only">Search orders</span>
            <Search aria-hidden="true" size={17} />
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search order number, name, phone or email"
              type="search"
              value={search}
            />
          </label>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        <FormField label="Status">
          <Select aria-label="Status" onChange={(event) => setStatus(event.target.value)} value={status}>
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>
        {pickupPoints.length > 0 && (
          <FormField label="Pickup point">
            <Select
              aria-label="Pickup point"
              onChange={(event) => setPickupPoint(event.target.value)}
              value={pickupPoint}
            >
              <option value="">All pickup points</option>
              {pickupPoints.map((point) => (
                <option key={point.id} value={point.name}>
                  {point.name}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        <Button disabled={loading} onClick={() => void loadOrders()} type="button" variant="secondary">
          <RefreshCw aria-hidden="true" size={15} /> Refresh
        </Button>
      </div>

      {loading && (
        <div className="studio-shop-state" role="status">
          <LoaderCircle aria-hidden="true" className="studio-spin" size={20} /> Loading orders…
        </div>
      )}
      {error && (
        <div className="studio-shop-state is-error" role="alert">
          <p>{error}</p>
          <Button onClick={() => void loadOrders()} type="button" variant="secondary">
            Try again
          </Button>
        </div>
      )}
      {!loading && !error && orders.length === 0 && (
        <div className="studio-shop-empty">
          <ShoppingBag aria-hidden="true" size={26} />
          <h2>No orders match yet.</h2>
          <p>New paid orders appear here and trigger a notification.</p>
        </div>
      )}
      {!loading && !error && orders.length > 0 && (
        <ul className="studio-shop-order-list">
          {orders.map((order) => (
            <li key={order.id}>
              <Link className="studio-shop-order-card" to={`/studio/shop/orders/${order.id}`}>
                <div className="studio-shop-order-card-head">
                  <strong>{order.order_number}</strong>
                  <span className={`studio-shop-status is-${order.status.toLowerCase()}`}>
                    {studioOrderStatusLabel(order)}
                  </span>
                </div>
                <p className="studio-shop-order-card-meta">
                  {formatOrderTime(order.created_at)} · {order.customer_name} · {order.phone}
                </p>
                <p className="studio-shop-order-card-items">
                  {order.items
                    .map((item) => `${item.quantity} × ${item.product_name}`)
                    .join(', ')}
                </p>
                <div className="studio-shop-order-card-foot">
                  <span>
                    {order.fulfilment_method === 'COLLECTION'
                      ? `Pick up${order.pickup_point_name ? ` · ${order.pickup_point_name}` : ''}`
                      : `Delivery${order.delivery_area_name ? ` · ${order.delivery_area_name}` : ''}`}
                  </span>
                  <strong>{formatKes(order.total)}</strong>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default StudioShopOrdersPage
