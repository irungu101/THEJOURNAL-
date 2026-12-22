import { LoaderCircle, RefreshCw, Search, ShoppingBag } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import { StudioShopTabs } from '../features/cart/StudioShopTabs'
import { shopApi } from '../features/cart/shopApi'
import type { ShopOrder } from '../features/cart/shopApi'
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
  const [collectCode, setCollectCode] = useState('')
  const [collectMessage, setCollectMessage] = useState('')
  const [collectError, setCollectError] = useState('')
  const [collecting, setCollecting] = useState(false)

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await shopApi.getStudioOrders({
        status,
        search: appliedSearch.trim() || undefined,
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
  }, [appliedSearch, status])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedSearch(search)
  }

  async function handleCollect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCollectMessage('')
    setCollectError('')
    if (!collectCode.trim()) {
      setCollectError('Enter the collection code or order number.')
      return
    }
    setCollecting(true)
    try {
      const collected = await shopApi.collectOrder(collectCode.trim())
      setCollectMessage(`Order ${collected.order_number} marked as collected.`)
      setCollectCode('')
      await loadOrders()
    } catch (caught) {
      setCollectError(
        caught instanceof ApiError
          ? caught.message
          : 'The order could not be collected right now.',
      )
    } finally {
      setCollecting(false)
    }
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
          <Select onChange={(event) => setStatus(event.target.value)} value={status}>
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>
        <Button disabled={loading} onClick={() => void loadOrders()} type="button" variant="secondary">
          <RefreshCw aria-hidden="true" size={15} /> Refresh
        </Button>
      </div>

      <section className="studio-shop-collect" aria-labelledby="collect-order-title">
        <div>
          <h2 id="collect-order-title">Collect order</h2>
          <p>Enter the buyer&apos;s collection code or order number at handover.</p>
        </div>
        <form className="studio-shop-collect-form" onSubmit={(event) => void handleCollect(event)}>
          <FormField label="Collection code or order number">
            <Input
              onChange={(event) => setCollectCode(event.target.value)}
              placeholder="ABCD1234 or JNL-2026-0001"
              value={collectCode}
            />
          </FormField>
          <Button loading={collecting} type="submit" variant="primary">
            Collect order
          </Button>
        </form>
        {collectMessage && (
          <p className="studio-form-success" role="status">
            {collectMessage}
          </p>
        )}
        {collectError && (
          <p className="studio-form-error" role="alert">
            {collectError}
          </p>
        )}
      </section>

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
                  <span>{order.fulfilment_method === 'COLLECTION' ? 'Pick up' : 'Delivery'}</span>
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
