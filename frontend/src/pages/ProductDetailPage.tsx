import { ArrowLeft, LoaderCircle, Star } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import {
  useInitializeProductCheckout,
  usePublicProduct,
} from '../features/products/productQueries'
import type {
  ProductCheckoutInitialization,
  ProductType,
} from '../features/products/productTypes'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import { useCart } from '../features/cart/CartContext'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioProducts.css'

const typeLabels: Record<ProductType, string> = {
  PHYSICAL: 'Physical product',
  DIGITAL: 'Digital product',
  SERVICE: 'Service',
}

function formatPrice(price: string, currency: string) {
  const amount = Number(price)
  if (!Number.isFinite(amount)) return `${currency} ${price}`
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

function ProductDetailPage() {
  usePageMeta('Product — The Journal', 'Product details and checkout from The Journal.')
  const { slug } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const productQuery = usePublicProduct(slug)
  const checkout = useInitializeProductCheckout()
  const [quantity, setQuantity] = useState('1')
  const [recipientName, setRecipientName] = useState('')
  const [phone, setPhone] = useState('')
  const [addressLine1, setAddressLine1] = useState('')
  const [addressLine2, setAddressLine2] = useState('')
  const [city, setCity] = useState('')
  const [region, setRegion] = useState('')
  const [postalCode, setPostalCode] = useState('')
  const [country, setCountry] = useState('')
  const [checkoutError, setCheckoutError] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [freeOrder, setFreeOrder] = useState<ProductCheckoutInitialization | null>(null)
  const [selectedVariantId, setSelectedVariantId] = useState('')
  const [cartMessage, setCartMessage] = useState('')
  const { addItem } = useCart()

  if (productQuery.isLoading) {
    return (
      <main className="public-product-detail">
        <p className="public-products-state" role="status">
          Loading product…
        </p>
      </main>
    )
  }

  if (productQuery.isError || !productQuery.data) {
    const notFound =
      productQuery.error instanceof ApiError && productQuery.error.status === 404
    return (
      <main className="public-product-detail">
        <div className="public-products-state" role="alert">
          <h1>{notFound ? 'Product not found' : 'Product unavailable'}</h1>
          <p>
            {notFound
              ? 'This product is not published or does not exist.'
              : 'The product could not be loaded right now. Please try again later.'}
          </p>
          <Link className="text-link" to="/products">
            <ArrowLeft aria-hidden="true" size={14} /> Back to products
          </Link>
        </div>
      </main>
    )
  }

  const product = productQuery.data
  const isPhysical = product.productType === 'PHYSICAL'
  const numericPrice = Number(product.price)
  const isFree = Number.isFinite(numericPrice) && numericPrice === 0
  const stock = product.stockQuantity
  const unavailable =
    product.availability !== 'AVAILABLE' ||
    (isPhysical && typeof stock === 'number' && stock <= 0)
  const loginPath = getAuthPath(
    '/login',
    `${location.pathname}${location.search}`,
  )

  async function handleCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCheckoutError('')
    if (!termsAccepted) {
      setCheckoutError('Please accept the no-refunds policy to continue.')
      return
    }
    const parsedQuantity = Number(quantity)
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity < 1) {
      setCheckoutError('Choose a valid quantity.')
      return
    }
    if (isPhysical) {
      if (!recipientName.trim() || !phone.trim() || !addressLine1.trim() || !city.trim() || !country.trim()) {
        setCheckoutError('Enter the recipient name, phone, address, city and country for delivery.')
        return
      }
    }
    try {
      const result = await checkout.mutateAsync({
        product_id: product.id,
        quantity: parsedQuantity,
        ...(isPhysical
          ? {
              recipient_name: recipientName.trim(),
              phone: phone.trim(),
              address_line_1: addressLine1.trim(),
              address_line_2: addressLine2.trim(),
              city: city.trim(),
              region: region.trim(),
              postal_code: postalCode.trim(),
              country: country.trim(),
            }
          : {}),
      })
      if (result.status === 'successful' && result.free) {
        setFreeOrder(result)
        return
      }
      if (result.authorizationUrl) {
        const authorizationUrl = checkoutNavigation.getSafePaystackAuthorizationUrl(
          result.authorizationUrl,
        )
        if (!authorizationUrl) {
          setCheckoutError(
            'Checkout could not be opened safely. Please try again later.',
          )
          return
        }
        checkoutNavigation.redirectToPaystack(authorizationUrl)
        return
      }
      setCheckoutError('Checkout could not be started. Please try again.')
    } catch (error) {
      setCheckoutError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Checkout could not be started. Please try again.',
      )
    }
  }

  const activeVariants = (product.variants ?? []).filter((variant) => variant.isActive)
  const selectedVariant = activeVariants.find((variant) => String(variant.id) === selectedVariantId)
  const unitPrice = Number(selectedVariant?.priceOverride ?? product.salePrice ?? product.price)

  function handleAddToCart() {
    if (activeVariants.length > 0 && !selectedVariant) {
      setCartMessage('Choose an option before adding to cart.')
      return
    }
    const quantityNumber = Math.max(1, Math.floor(Number(quantity) || 1))
    const variantStock = selectedVariant?.stockQuantity ?? null
    const availableStock = variantStock ?? (isPhysical ? stock ?? null : null)
    if (typeof availableStock === 'number' && availableStock <= 0) {
      setCartMessage('This item is sold out.')
      return
    }
    addItem(
      {
        productId: product.id,
        variantId: selectedVariant?.id ?? null,
        slug: product.slug,
        name: product.name,
        variantName: selectedVariant ? `${selectedVariant.name}: ${selectedVariant.value}` : undefined,
        price: Number.isFinite(unitPrice) ? unitPrice : 0,
        imageUrl: product.coverImageUrl,
        stock: availableStock,
      },
      quantityNumber,
    )
    setCartMessage('Added to cart.')
  }

  return (
    <main className="public-product-detail">
      <Link className="text-link" to="/products">
        <ArrowLeft aria-hidden="true" size={14} /> All products
      </Link>
      <div className="public-product-badges" style={{ marginTop: '1rem' }}>
        <span className="public-product-badge">
          {typeLabels[product.productType]}
        </span>
        {product.isFeatured && (
          <span className="public-product-badge is-featured">
            <Star aria-hidden="true" size={11} /> Featured
          </span>
        )}
        {unavailable && (
          <span className="public-product-badge is-unavailable">
            {isPhysical && typeof stock === 'number' && stock <= 0
              ? 'Out of stock'
              : 'Currently unavailable'}
          </span>
        )}
      </div>
      <h1>{product.name}</h1>
      <p className="public-product-meta">
        {isFree ? 'Free' : formatPrice(product.price, product.currency)} ·{' '}
        {unavailable ? 'Currently unavailable' : 'Available'}
        {product.sku && ` · SKU: ${product.sku}`}
        {isPhysical && typeof stock === 'number' && stock > 0 && ` · ${stock} in stock`}
      </p>
      {product.coverImageUrl && (
        <img
          alt=""
          className="public-product-detail-cover"
          src={product.coverImageUrl}
        />
      )}
      {product.shortDescription && (
        <p className="public-product-detail-description">
          {product.shortDescription}
        </p>
      )}
      {product.fullDescription && (
        <p className="public-product-detail-description">
          {product.fullDescription}
        </p>
      )}
      {product.productType === 'DIGITAL' && (
        <p className="public-product-note">
          Digital product. After verified payment, your download link appears
          in your reader account and on the confirmation screen.
        </p>
      )}
      {product.productType === 'PHYSICAL' && (
        <p className="public-product-note">
          Physical product. The publication arranges delivery using the address
          you provide at checkout.
        </p>
      )}

      {freeOrder ? (
        <section className="public-product-note" role="status">
          <h2>Order confirmed</h2>
          <p>
            {product.productType === 'DIGITAL'
              ? 'Your free digital product is ready in your reader account.'
              : 'Your free order has been recorded in your reader account.'}
          </p>
          {freeOrder.order?.digital_delivery_url && (
            <p>
              <a
                className="text-link"
                href={freeOrder.order.digital_delivery_url}
                rel="noreferrer"
                target="_blank"
              >
                Open your digital product
              </a>
            </p>
          )}
          <Link className="text-link" to="/account#product-orders">
            View your product orders
          </Link>
        </section>
      ) : unavailable ? (
        <p className="public-product-note">
          This product is not available for purchase right now.
        </p>
      ) : !user ? (
        <section className="public-product-note">
          <p>Sign in with a reader account to purchase this product.</p>
          <Link className="button button-primary" to={loginPath}>
            Log in to continue
          </Link>
        </section>
      ) : user.role !== 'READER' ? (
        <p className="public-product-note">
          Product checkout is available from a reader account. This account
          cannot place orders.
        </p>
      ) : (
        <section aria-labelledby="product-checkout-title">
          <h2 id="product-checkout-title" className="eyebrow">
            Checkout
          </h2>
          <p className="public-product-meta">
            Price confirmed by the publication at checkout:{' '}
            <strong>{isFree ? 'Free' : formatPrice(product.price, product.currency)}</strong>
          </p>
          <form onSubmit={(event) => void handleCheckout(event)} noValidate>
            {isPhysical && (
              <div className="public-product-meta">
                <label>
                  Recipient name
                  <input
                    onChange={(event) => setRecipientName(event.target.value)}
                    required
                    type="text"
                    value={recipientName}
                  />
                </label>
                <label>
                  Phone
                  <input
                    onChange={(event) => setPhone(event.target.value)}
                    required
                    type="text"
                    value={phone}
                  />
                </label>
                <label>
                  Address line 1
                  <input
                    onChange={(event) => setAddressLine1(event.target.value)}
                    required
                    type="text"
                    value={addressLine1}
                  />
                </label>
                <label>
                  Address line 2 (optional)
                  <input
                    onChange={(event) => setAddressLine2(event.target.value)}
                    type="text"
                    value={addressLine2}
                  />
                </label>
                <label>
                  City
                  <input
                    onChange={(event) => setCity(event.target.value)}
                    required
                    type="text"
                    value={city}
                  />
                </label>
                <label>
                  Region / County
                  <input
                    onChange={(event) => setRegion(event.target.value)}
                    type="text"
                    value={region}
                  />
                </label>
                <label>
                  Postal code (optional)
                  <input
                    onChange={(event) => setPostalCode(event.target.value)}
                    type="text"
                    value={postalCode}
                  />
                </label>
                <label>
                  Country
                  <input
                    onChange={(event) => setCountry(event.target.value)}
                    required
                    type="text"
                    value={country}
                  />
                </label>
              </div>
            )}
            {activeVariants.length > 0 && (
              <label>
                Option
                <select
                  onChange={(event) => setSelectedVariantId(event.target.value)}
                  required
                  value={selectedVariantId}
                >
                  <option value="">Choose an option</option>
                  {activeVariants.map((variant) => (
                    <option
                      disabled={variant.stockQuantity !== null && variant.stockQuantity <= 0}
                      key={variant.id}
                      value={variant.id}
                    >
                      {variant.name}: {variant.value}
                      {variant.stockQuantity !== null && variant.stockQuantity <= 0 ? ' (Sold out)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Quantity
              <input
                inputMode="numeric"
                max={Math.min(25, isPhysical && typeof stock === 'number' ? stock : 25)}
                min={1}
                onChange={(event) => setQuantity(event.target.value)}
                required
                type="number"
                value={quantity}
              />
            </label>
            <button className="button button-outline" onClick={handleAddToCart} type="button">
              Add to cart
            </button>
            {cartMessage && <p role="status">{cartMessage}</p>}
            <label className="checkout-terms-check">
              <input
                checked={termsAccepted}
                onChange={(event) => setTermsAccepted(event.target.checked)}
                type="checkbox"
              />
              <span>
                All sales are final. See our{' '}
                <Link to="/refund-policy">No Refunds policy</Link>.
              </span>
            </label>
            {checkoutError && (
              <p className="public-products-state" role="alert">
                {checkoutError}
              </p>
            )}
            {isPhysical && (
              <p className="public-product-meta">
                Delivery information is stored only to fulfil physical orders.
                Shipping and tracking are managed manually by the publication.
              </p>
            )}
            <button
              className="button button-primary"
              disabled={checkout.isPending || !termsAccepted}
              type="submit"
            >
              {checkout.isPending && (
                <LoaderCircle aria-hidden="true" size={15} />
              )}
              {isFree
                ? 'Complete free order'
                : `Pay ${formatPrice(
                    (numericPrice * (Number(quantity) || 1)).toFixed(2),
                    product.currency,
                  )}`}
            </button>
          </form>
        </section>
      )}
    </main>
  )
}

export default ProductDetailPage
