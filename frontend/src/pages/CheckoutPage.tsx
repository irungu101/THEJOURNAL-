import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  RadioCards,
  Select,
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
import Money from '../components/common/Money'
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
  const [pickupPointId, setPickupPointId] = useState<number | null>(null)
  const [deliveryAreaId, setDeliveryAreaId] = useState<number | null>(null)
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
        const points = value.pickup_points ?? []
        const firstEligible = points.find((point) =>
          items.every(
            (item) =>
              point.product_ids.length === 0 ||
              point.product_ids.includes(item.productId),
          ),
        )
        if (firstEligible) setPickupPointId(firstEligible.id)
        const areas = value.delivery_areas ?? []
        if (areas.length > 0) setDeliveryAreaId(areas[0].id)
      })
      .catch(() => {
        if (active) setSettings(null)
      })
    return () => {
      active = false
    }
    // Only load once; the cart does not change while checkout is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pickupPoints = useMemo(
    () => (settings?.pickup_points ?? []).filter((point) => point.is_active),
    [settings],
  )
  const deliveryAreas = useMemo(
    () => (settings?.delivery_areas ?? []).filter((area) => area.is_active),
    [settings],
  )
  const pointAllowed = (productIds: number[]) =>
    items.every(
      (item) => productIds.length === 0 || productIds.includes(item.productId),
    )
  const selectedPoint = pickupPoints.find((point) => point.id === pickupPointId)
  const selectedArea = deliveryAreas.find((area) => area.id === deliveryAreaId)
  const selectedPointBlocked = Boolean(
    selectedPoint && !pointAllowed(selectedPoint.product_ids),
  )

  const blockingPickup = items.filter((item) => item.pickupEnabled === false)
  const blockingDelivery = items.filter((item) => item.deliveryEnabled === false)
  const pickupAvailable = blockingPickup.length === 0
  const deliveryAvailable =
    Boolean(settings?.delivery_enabled) && blockingDelivery.length === 0
  const freeDeliveryThreshold = settings?.free_delivery_threshold
    ? Number(settings.free_delivery_threshold)
    : null
  const qualifiesFreeDelivery =
    freeDeliveryThreshold !== null &&
    Number.isFinite(freeDeliveryThreshold) &&
    subtotal >= freeDeliveryThreshold
  const deliveryFee =
    method === 'DELIVERY' && deliveryAvailable
      ? qualifiesFreeDelivery
        ? 0
        : deliveryAreas.length > 0
          ? Number(selectedArea?.fee) || 0
          : Number(settings?.delivery_fee) || 0
      : 0
  const total = subtotal + deliveryFee
  const minimumOrder = settings?.minimum_order ? Number(settings.minimum_order) : null
  const belowMinimum =
    minimumOrder !== null && Number.isFinite(minimumOrder) && subtotal < minimumOrder

  useEffect(() => {
    if (method === 'COLLECTION' && !pickupAvailable && deliveryAvailable) {
      setMethod('DELIVERY')
    } else if (method === 'DELIVERY' && !deliveryAvailable && pickupAvailable) {
      setMethod('COLLECTION')
    }
  }, [method, pickupAvailable, deliveryAvailable])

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
    if (method === 'COLLECTION' && !pickupAvailable) {
      const names = blockingPickup.map((item) => `“${item.name}”`).join(', ')
      errors.method = `${names} cannot be collected. Choose delivery or remove it from your cart.`
    }
    if (method === 'DELIVERY' && !deliveryAvailable) {
      errors.method = blockingDelivery.length
        ? `${blockingDelivery.map((item) => `“${item.name}”`).join(', ')} is pickup only. Choose pickup or remove it to use delivery.`
        : 'Delivery is not available. Choose pick up instead.'
    }
    if (belowMinimum) {
      errors.method = `The minimum order is ${formatKes(minimumOrder ?? 0)}. Add ${formatKes((minimumOrder ?? 0) - subtotal)} more to check out.`
    }
    if (method === 'COLLECTION' && pickupPoints.length > 0) {
      if (!selectedPoint) errors.pickupPoint = 'Choose a pickup point.'
      else if (selectedPointBlocked) {
        errors.pickupPoint =
          'This pickup point does not have every item in your cart. Choose another point.'
      }
    }
    if (method === 'DELIVERY' && deliveryAreas.length > 0 && !selectedArea) {
      errors.deliveryArea = 'Choose a delivery area.'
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
          ...(method === 'COLLECTION' && selectedPoint
            ? { pickup_point_id: selectedPoint.id }
            : {}),
          ...(method === 'DELIVERY' && selectedArea
            ? { delivery_area_id: selectedArea.id }
            : {}),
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
      <div className="shop-page">
        <div className="shop-empty">
          <h1>Your cart is empty.</h1>
          <p>Add something from the shop before checking out.</p>
          <button className="button button-primary" onClick={() => navigate('/products')} type="button">
            Visit the shop
          </button>
        </div>
      </div>
    )
  }

  const deliveryLabel = qualifiesFreeDelivery
    ? 'Delivery · Free'
    : deliveryAreas.length > 0 && selectedArea
      ? `Delivery · ${formatKes(selectedArea.fee)}`
      : `Delivery · ${formatKes(settings?.delivery_fee ?? 0)}`

  return (
    <div className="shop-page checkout-page">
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
            {blockingPickup.length > 0 && (
              <p className="cart-summary-note">
                {blockingPickup.map((item) => `“${item.name}”`).join(', ')}{' '}
                {blockingPickup.length === 1 ? 'cannot' : 'cannot'} be collected.
                {settings?.delivery_enabled
                  ? ' Choose delivery, or remove it from your cart.'
                  : ' Remove it from your cart to check out.'}
              </p>
            )}
            {settings?.delivery_enabled && blockingDelivery.length > 0 && (
              <p className="cart-summary-note">
                {blockingDelivery.map((item) => `“${item.name}”`).join(', ')}{' '}
                {blockingDelivery.length === 1 ? 'is' : 'are'} pickup only. Choose pickup,
                or remove {blockingDelivery.length === 1 ? 'it' : 'them'} to use delivery.
              </p>
            )}
            {!pickupAvailable && !deliveryAvailable && (
              <p className="shop-error" role="alert">
                Some items in your cart cannot be collected or delivered together. Remove an
                item to continue.
              </p>
            )}
            {belowMinimum && (
              <p className="cart-summary-note">
                The minimum order is {formatKes(minimumOrder ?? 0)}. Add{' '}
                {formatKes((minimumOrder ?? 0) - subtotal)} more to check out.
              </p>
            )}
            <RadioCards<Fulfilment>
              legend="Fulfilment"
              name="fulfilment_method"
              onChange={setMethod}
              options={[
                ...(pickupAvailable
                  ? [
                      {
                        value: 'COLLECTION' as Fulfilment,
                        label: 'Pick up',
                        description:
                          pickupPoints.length > 0
                            ? 'Choose a pickup point below.'
                            : settings?.collection_address ||
                              'Collection point details are shown after payment.',
                      },
                    ]
                  : []),
                ...(deliveryAvailable
                  ? [
                      {
                        value: 'DELIVERY' as Fulfilment,
                        label: deliveryLabel,
                        description: qualifiesFreeDelivery
                          ? 'Free delivery on this order.'
                          : selectedArea?.estimated_time
                            ? `Delivered in ${selectedArea.estimated_time}.`
                            : 'We will contact you to arrange delivery.',
                      },
                    ]
                  : []),
              ]}
              value={method}
            />

            {method === 'COLLECTION' && pickupPoints.length > 0 && (
              <fieldset className="shop-pickup-fieldset">
                <legend>Choose a pickup point</legend>
                {fieldErrors.pickupPoint && (
                  <p className="shop-error" role="alert">
                    {fieldErrors.pickupPoint}
                  </p>
                )}
                <ul className="studio-shop-pickup-point-list">
                  {pickupPoints.map((point) => {
                    const allowed = pointAllowed(point.product_ids)
                    const selected = point.id === pickupPointId
                    return (
                      <li key={point.id}>
                        <label
                          className={`studio-shop-pickup-option${selected ? ' is-selected' : ''}${allowed ? '' : ' is-blocked'}`}
                        >
                          <input
                            checked={selected}
                            disabled={!allowed}
                            name="pickup_point"
                            onChange={() => setPickupPointId(point.id)}
                            type="radio"
                            value={point.id}
                          />
                          <span>
                            <strong>{point.name}</strong>
                            <small>{point.address}</small>
                            {point.phone && <small>Phone: {point.phone}</small>}
                            {point.hours && <small>Hours: {point.hours}</small>}
                            {point.notes && <small>{point.notes}</small>}
                            {!allowed && (
                              <small>Not all items in your cart are available here.</small>
                            )}
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </fieldset>
            )}

            {method === 'COLLECTION' &&
              pickupPoints.length === 0 &&
              settings?.collection_hours && (
                <p className="cart-summary-note">
                  Pick up hours: {settings.collection_hours}
                </p>
              )}

            {method === 'DELIVERY' && deliveryAvailable && (
              <div className="checkout-fields">
                {deliveryAreas.length > 0 && (
                  <FormField
                    error={fieldErrors.deliveryArea}
                    hint="The delivery fee depends on your area."
                    label="Delivery area"
                    required
                  >
                    <Select
                      aria-label="Delivery area"
                      onChange={(event) =>
                        setDeliveryAreaId(event.target.value ? Number(event.target.value) : null)
                      }
                      value={deliveryAreaId ?? ''}
                    >
                      <option value="">Choose a delivery area</option>
                      {deliveryAreas.map((area) => (
                        <option key={area.id} value={area.id}>
                          {area.name} · {formatKes(area.fee)}
                          {area.estimated_time ? ` · ${area.estimated_time}` : ''}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                )}
                <FormField label="Delivery address">
                  <Input
                    autoComplete="street-address"
                    onChange={(event) => setAddress(event.target.value)}
                    type="text"
                    value={address}
                  />
                </FormField>
                <FormField label="Town or area">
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
              </div>
            )}

            <div className="checkout-fields">
              {method === 'COLLECTION' && (
                <FormField hint="Optional." label="Order note">
                  <Textarea
                    onChange={(event) => setNote(event.target.value)}
                    rows={2}
                    value={note}
                  />
                </FormField>
              )}
              {method === 'DELIVERY' && (
                <FormField hint="Optional." label="Delivery notes or order note">
                  <Textarea
                    onChange={(event) => setNote(event.target.value)}
                    rows={3}
                    value={note}
                  />
                </FormField>
              )}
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
          <p className="checkout-currency-note">
            You will be charged in Kenyan shillings. The USD amount is an estimate.
          </p>
          <ActionBar>
            <Button
              disabled={submitting || belowMinimum || (!pickupAvailable && !deliveryAvailable)}
              loading={submitting}
              type="submit"
              variant="primary"
            >
              {submitting ? 'Starting secure payment…' : `Pay ${formatKes(total)}`}
            </Button>
          </ActionBar>
          <div className="checkout-next-step">
            <strong>What happens next</strong>
            <p>
              You pay now. We confirm your order within{' '}
              {settings?.confirmation_time_message || '1 to 2 hours'}. Then{' '}
              {method === 'COLLECTION'
                ? `you collect it at ${selectedPoint?.name || settings?.collection_address || 'the pickup point'}.`
                : `we deliver to ${selectedArea?.name || 'your area'}${
                    selectedArea?.estimated_time ? ` in ${selectedArea.estimated_time}` : ''
                  }.`}
            </p>
          </div>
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
                <strong>
                  <Money amount={item.price * item.quantity} />
                </strong>
              </li>
            ))}
          </ul>
          <p className="cart-summary-line">
            <span>Subtotal</span>
            <strong>
              <Money amount={subtotal} />
            </strong>
          </p>
          <p className="cart-summary-line">
            <span>Delivery</span>
            <strong>
              {method === 'DELIVERY' && deliveryFee > 0 ? (
                <Money amount={deliveryFee} />
              ) : (
                'Free'
              )}
            </strong>
          </p>
          {qualifiesFreeDelivery && method === 'DELIVERY' && (
            <p className="cart-summary-note">
              Free delivery on orders from {formatKes(freeDeliveryThreshold ?? 0)}.
            </p>
          )}
          <p className="cart-summary-line cart-summary-total">
            <span>Total</span>
            <strong>
              <Money amount={total} />
            </strong>
          </p>
          {settings?.collection_hours && method === 'COLLECTION' && pickupPoints.length === 0 && (
            <p className="cart-summary-note">
              Collection hours: {settings.collection_hours}
            </p>
          )}
          {method === 'COLLECTION' && selectedPoint && (
            <p className="cart-summary-note">
              Pick up at {selectedPoint.name} · {selectedPoint.address}
            </p>
          )}
          {method === 'DELIVERY' && selectedArea && (
            <p className="cart-summary-note">
              Delivery to {selectedArea.name}
              {selectedArea.estimated_time ? ` · ${selectedArea.estimated_time}` : ''}
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}

export default CheckoutPage
