import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import { useCart } from '../features/cart/CartContext'
import { shopApi } from '../features/cart/shopApi'
import type { PublicShopSettings } from '../features/cart/shopApi'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import { usePageMeta } from '../hooks/usePageMeta'
import './ShopPages.css'

const KENYAN_PHONE = /^(?:\+?254|0)[71]\d{8}$/

function formatKes(value: number) {
  return `KES ${Math.round(value).toLocaleString('en-KE')}`
}

function CheckoutPage() {
  usePageMeta('Checkout — The Journal', 'Complete your shop order.')
  const { user } = useAuth()
  const navigate = useNavigate()
  const { items, subtotal, clearCart } = useCart()
  const [settings, setSettings] = useState<PublicShopSettings | null>(null)
  const [fullName, setFullName] = useState(user?.displayName ?? '')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState(user?.email ?? '')
  const [note, setNote] = useState('')
  const [method, setMethod] = useState<'COLLECTION' | 'DELIVERY'>('COLLECTION')
  const [address, setAddress] = useState('')
  const [city, setCity] = useState('')
  const [region, setRegion] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let active = true
    shopApi
      .getPublicSettings()
      .then((value) => {
        if (active) setSettings(value)
      })
      .catch(() => {
        if (active) setSettings(null)
      })
    return () => {
      active = false
    }
  }, [])

  const deliveryFee = method === 'DELIVERY' && settings?.delivery_enabled
    ? Number(settings.delivery_fee) || 0
    : 0
  const total = subtotal + deliveryFee

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!fullName.trim()) return setError('Enter the name for this order.')
    if (!KENYAN_PHONE.test(phone.trim())) {
      return setError('Enter a valid Kenyan phone number, such as 0712345678.')
    }
    if (!email.trim() || !email.includes('@')) return setError('Enter a valid email address.')
    if (method === 'DELIVERY' && (!address.trim() || !city.trim())) {
      return setError('Enter the delivery address and town or city.')
    }
    if (!termsAccepted) return setError('Please accept the no-refunds policy to continue.')
    if (items.length === 0) return setError('Your cart is empty.')
    setSubmitting(true)
    try {
      const result = await shopApi.initializeCheckout({
        items: items.map((item) => ({
          product_id: item.productId,
          variant_id: item.variantId ?? null,
          quantity: item.quantity,
        })),
        customer: {
          full_name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          note: note.trim(),
          ...(method === 'DELIVERY' ? { address: address.trim(), city: city.trim(), region: region.trim() } : {}),
        },
        fulfilment_method: method,
        terms_accepted: true,
      })
      const authorizationUrl = checkoutNavigation.getSafePaystackAuthorizationUrl(result.authorizationUrl)
      if (!authorizationUrl) {
        setError('Checkout could not be opened safely. Please try again later.')
        return
      }
      clearCart()
      checkoutNavigation.redirectToPaystack(authorizationUrl)
    } catch (caught) {
      if (caught instanceof ApiError && caught.message) setError(caught.message)
      else setError('Checkout could not be started. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (items.length === 0) {
    return (
      <main className="shop-page">
        <div className="shop-empty">
          <h1>Your cart is empty.</h1>
          <p>Add something from the shop before checking out.</p>
          <button className="button button-primary" onClick={() => navigate('/products')} type="button">
            Visit the shop
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="shop-page">
      <header className="shop-page-header">
        <span className="eyebrow">Shop checkout</span>
        <h1>Checkout</h1>
      </header>

      <div className="checkout-layout">
        <form className="checkout-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            Full name
            <input onChange={(e) => setFullName(e.target.value)} required type="text" value={fullName} />
          </label>
          <label>
            Kenyan phone number
            <input
              inputMode="tel"
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0712345678"
              required
              type="tel"
              value={phone}
            />
          </label>
          <label>
            Email for your receipt
            <input onChange={(e) => setEmail(e.target.value)} required type="email" value={email} />
          </label>
          <label>
            Note for the order (optional)
            <textarea onChange={(e) => setNote(e.target.value)} rows={3} value={note} />
          </label>

          <fieldset className="checkout-method">
            <legend>How to receive your order</legend>
            <label className="checkout-radio">
              <input
                checked={method === 'COLLECTION'}
                name="method"
                onChange={() => setMethod('COLLECTION')}
                type="radio"
              />
              <span>
                <strong>Collection</strong>
                <small>{settings?.collection_address || 'Collection point shown after payment.'}</small>
              </span>
            </label>
            {settings?.delivery_enabled && (
              <label className="checkout-radio">
                <input
                  checked={method === 'DELIVERY'}
                  name="method"
                  onChange={() => setMethod('DELIVERY')}
                  type="radio"
                />
                <span>
                  <strong>Delivery · {formatKes(Number(settings.delivery_fee) || 0)}</strong>
                  <small>We will contact you to arrange delivery.</small>
                </span>
              </label>
            )}
          </fieldset>

          {method === 'DELIVERY' && (
            <div className="checkout-address">
              <label>
                Delivery address
                <input onChange={(e) => setAddress(e.target.value)} required type="text" value={address} />
              </label>
              <label>
                Town or city
                <input onChange={(e) => setCity(e.target.value)} required type="text" value={city} />
              </label>
              <label>
                Region (optional)
                <input onChange={(e) => setRegion(e.target.value)} type="text" value={region} />
              </label>
            </div>
          )}

          <label className="checkout-terms-check">
            <input
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              type="checkbox"
            />
            <span>
              All sales are final. See our <Link to="/refund-policy">No Refunds policy</Link>.
            </span>
          </label>

          {error && <p className="shop-error" role="alert">{error}</p>}
          <button className="button button-primary" disabled={submitting || !termsAccepted} type="submit">
            {submitting ? 'Starting secure payment…' : `Pay ${formatKes(total)}`}
          </button>
        </form>

        <aside className="cart-summary">
          <h2>Order summary</h2>
          <ul className="checkout-items">
            {items.map((item) => (
              <li key={`${item.productId}-${item.variantId ?? 'base'}`}>
                <span>
                  {item.quantity} × {item.name}
                  {item.variantName ? ` (${item.variantName})` : ''}
                </span>
                <strong>{formatKes(item.price * item.quantity)}</strong>
              </li>
            ))}
          </ul>
          <p className="cart-summary-line"><span>Subtotal</span><strong>{formatKes(subtotal)}</strong></p>
          {deliveryFee > 0 && (
            <p className="cart-summary-line"><span>Delivery</span><strong>{formatKes(deliveryFee)}</strong></p>
          )}
          <p className="cart-summary-line cart-summary-total"><span>Total</span><strong>{formatKes(total)}</strong></p>
          {settings?.collection_hours && <p className="cart-summary-note">Collection hours: {settings.collection_hours}</p>}
        </aside>
      </div>
    </main>
  )
}

export default CheckoutPage
