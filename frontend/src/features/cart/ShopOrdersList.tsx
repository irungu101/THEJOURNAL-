import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../auth/apiClient'
import { shopApi } from './shopApi'
import type { ShopOrder } from './shopApi'
import { formatKes } from './format'

export function ShopOrdersList() {
  const [orders, setOrders] = useState<ShopOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    shopApi
      .getOrders()
      .then((value) => {
        if (active) setOrders(Array.isArray(value) ? value : [])
      })
      .catch((caught) => {
        if (active) setError(caught instanceof ApiError ? caught.message : 'Your shop orders could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="shop-orders-list" id="shop-orders">
      <span className="eyebrow">Shop</span>
      <h2>Shop orders</h2>
      {loading && <p role="status">Loading your shop orders…</p>}
      {error && <p role="alert" className="reader-query-error">{error}</p>}
      {!loading && !error && orders.length === 0 && (
        <p className="reader-empty-state">You have no shop orders yet.</p>
      )}
      {orders.length > 0 && (
        <ul className="shop-orders-rows">
          {orders.map((order) => (
            <li key={order.id}>
              <div>
                <strong>{order.order_number}</strong>
                <span>{order.status_display} · {formatKes(order.total)}</span>
              </div>
              <Link className="button button-outline" to={`/orders/${order.id}`}>
                View receipt
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
