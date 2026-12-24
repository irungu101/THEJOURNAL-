import { NavLink } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { shopApi } from './shopApi'

export function StudioShopTabs() {
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    let active = true
    shopApi
      .getStudioOrderSummary()
      .then((summary) => {
        if (active) setUnread(summary.unread_count)
      })
      .catch(() => {
        if (active) setUnread(0)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <nav aria-label="Shop tabs" className="studio-shop-tabs">
      <NavLink
        className={({ isActive }) =>
          `studio-shop-tab${isActive || window.location.pathname.startsWith('/studio/shop/orders') ? ' is-active' : ''}`
        }
        to="/studio/shop"
      >
        Orders received
        {unread > 0 && (
          <span aria-label={`${unread} unconfirmed`} className="studio-shop-unread-badge">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </NavLink>
      <NavLink className={({ isActive }) => `studio-shop-tab${isActive ? ' is-active' : ''}`} to="/studio/products">
        Products
      </NavLink>
      <NavLink
        className={({ isActive }) => `studio-shop-tab${isActive ? ' is-active' : ''}`}
        to="/studio/shop/settings"
      >
        Pickup and delivery
      </NavLink>
      <NavLink
        className={({ isActive }) => `studio-shop-tab${isActive ? ' is-active' : ''}`}
        to="/studio/shop/collect"
      >
        Collect order
      </NavLink>
    </nav>
  )
}
