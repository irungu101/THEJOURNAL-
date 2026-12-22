import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  RadioCards,
  Textarea,
} from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import { useCart } from '../features/cart/CartContext'
import { normalizeKenyanPhone } from '../features/cart/phone'
import { shopApi } from '../features/cart/shopApi'
import type { PublicShopSettings } from '../features/cart/shopApi'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import { usePageMeta } from '../hooks/usePageMeta'
import { formatKes } from '../lib/money'
import './ShopPages.css'

type Fulfilment = 'COLLECTION' | 'DELIVERY'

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
  const [method, setMethod] = useState<Fulfilment>('COLLECTION')
  const [address, setAddress] = useState('')
  const [city, setCity] = useState('')
  const [region, setRegion] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let active = true
    shopApi
      .getPublicSettings()
      .then((value) => {
        if (!active) return
        setSettings(value)
        if (!value.delivery_enabled) setMethod('COLLECTION')
      })
      .catch(() => {
        if (active) setSettings(null)
      })
    return () => {
      active = false
    }
  }, [])

  const deliveryFee =
    method === 'DELIVERY' && settings?.delivery_enabled
      ? Number(settings.delivery_fee) || 0
      : 0
  const total = subtotal + deliveryFee
  const deliveryAvailable = Boolean(settings?.delivery_enabled)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const errors: Record<string, string> = {}
    if (!fullName.trim()) errors.fullName = 'Enter your full name.'
    const normalizedPhone = normalizeKenyanPhone(phone)
    if (!phone.trim()) errors.phone = 'Enter your phone number.'
    else if (!normalizedPhone) {
      errors.phone = 'Enter a valid Kenyan phone number, for example 0712 345 678.'
    }
    if (!email.trim() || !email.includes('@')) {
      errors.email = 'Enter a valid email address for your receipt.'
    }
    if (method === 'DELIVERY' && !deliveryAvailable) {
      errors.method = 'Delivery is not available. Choose pick up instead.'
    }
    if (items.length === 0) errors.items = 'Your cart is empty.'
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      setError('Please check the highlighted details and try again.')
      return
    }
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
          phone: normalizedPhone ?? phone.trim(),
          email: email.trim(),
          note: note.trim(),
          address: address.trim(),
          city: city.trim(),
          region: region.trim(),
        },
        fulfilment_method: method,
      })
      const authorizationUrl = checkoutNavigation.getSafePaystackAuthorizationUrl(
        result.authorizationUrl,
      )
      if (!authorizationUrl) {
        setError('Checkout could not be opened safely. Please try again later.')
        return
      }
      clearCart()
      checkoutNavigation.redirectToPaystack(authorizationUrl)
    } catch (caught) {
      if (caught instanceof ApiError && caught.message) {
        setError(caught.message)
        setFieldErrors(caught.fieldErrors)
      } else {
        setError('Checkout could not be started. Please try again.')
      }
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
    <main className="shop-page checkout-page">
      <header className="shop-page-header">
        <span className="eyebrow">Shop checkout</span>
        <h1>Checkout</h1>
      </header>

      <div className="checkout-layout">
        <form className="checkout-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <FormSection title="Your details">
            <div className="checkout-fields">
              <FormField error={fieldErrors.fullName} label="Full name" required>
                <Input
                  autoComplete="name"
                  onChange={(event) => setFullName(event.target.value)}
                  required
                  type="text"
                  value={fullName}
                />
              </FormField>
              <FormField
                error={fieldErrors.phone}
                hint="Kenyan number, for example 0712 345 678. We save it as +254 712 345 678."
                label="Phone"
                required
              >
                <Input
                  autoComplete="tel"
                  inputMode="tel"
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="0712 345 678"
                  required
                  type="tel"
                  value={phone}
                />
              </FormField>
              <FormField error={fieldErrors.email} label="Email" required>
                <Input
                  autoComplete="email"
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  type="email"
                  value={email}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection
            description="Choose how you would like to get your order."
            title="How would you like to receive your order?"
          >
            {fieldErrors.method && (
              <p className="shop-error" role="alert">
                {fieldErrors.method}
              </p>
            )}
            <RadioCards<Fulfilment>
              legend="Fulfilment"
              name="fulfilment_method"
              onChange={setMethod}
              options={[
                {
                  value: 'COLLECTION',
                  label: 'Pick up',
                  description:
                    settings?.collection_address ||
                    'Collection point details are shown after payment.',
                },
                ...(deliveryAvailable
                  ? [
                      {
                        value: 'DELIVERY' as Fulfilment,
                        label: `Delivery · ${formatKes(settings?.delivery_fee ?? 0)}`,
                        description: 'We will contact you to arrange delivery.',
                      },
                    ]
                  : []),
              ]}
              value={method}
            />
            {method === 'COLLECTION' && settings?.collection_hours && (
              <p className="cart-summary-note">
                Pick up hours: {settings.collection_hours}
              </p>
            )}
            <div className="checkout-fields">
              <FormField hint="Optional." label="Address or delivery address">
                <Input
                  autoComplete="street-address"
                  onChange={(event) => setAddress(event.target.value)}
                  type="text"
                  value={address}
                />
              </FormField>
              <FormField hint="Optional." label="Town or area">
                <Input
                  autoComplete="address-level2"
                  onChange={(event) => setCity(event.target.value)}
                  type="text"
                  value={city}
                />
              </FormField>
              <FormField hint="Optional." label="Region or county">
                <Input
                  autoComplete="address-level1"
                  onChange={(event) => setRegion(event.target.value)}
                  type="text"
                  value={region}
                />
              </FormField>
              <FormField hint="Optional." label="Delivery notes or order note">
                <Textarea
                  onChange={(event) => setNote(event.target.value)}
                  rows={3}
                  value={note}
                />
              </FormField>
            </div>
          </FormSection>

          <p className="checkout-terms-note">
            By paying you agree to our <Link to="/terms-of-service">Terms</Link>.
          </p>
          {error && (
            <p className="shop-error" role="alert">
              {error}
            </p>
          )}
          <ActionBar>
            <Button
              disabled={submitting}
              loading={submitting}
              type="submit"
              variant="primary"
            >
              {submitting ? 'Starting secure payment…' : `Pay ${formatKes(total)}`}
            </Button>
          </ActionBar>
        </form>

        <aside className="cart-summary checkout-summary">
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
          <p className="cart-summary-line">
            <span>Subtotal</span>
            <strong>{formatKes(subtotal)}</strong>
          </p>
          <p className="cart-summary-line">
            <span>Delivery</span>
            <strong>{deliveryFee > 0 ? formatKes(deliveryFee) : 'Free'}</strong>
          </p>
          <p className="cart-summary-line cart-summary-total">
            <span>Total</span>
            <strong>{formatKes(total)}</strong>
          </p>
          {settings?.collection_hours && method === 'COLLECTION' && (
            <p className="cart-summary-note">
              Collection hours: {settings.collection_hours}
            </p>
          )}
        </aside>
      </div>
    </main>
  )
}

export default CheckoutPage
