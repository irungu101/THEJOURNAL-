import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowLeft, Minus, Plus, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import { useCart } from '../features/cart/CartContext'
import { usePublicProduct } from '../features/products/productQueries'
import type { ProductType } from '../features/products/productTypes'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { Button, FormField, Select } from '../components/ui/StudioForm'
import { usePageMeta } from '../hooks/usePageMeta'
import Money from '../components/common/Money'
import './StudioProducts.css'
import './ShopPages.css'

const typeLabels: Record<ProductType, string> = {
  PHYSICAL: 'Physical product',
  DIGITAL: 'Product',
  SERVICE: 'Service',
}

function ProductDetailPage() {
  usePageMeta('Product — The Journal', 'Product details from The Journal.')
  const { slug } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { shopEnabled } = useSiteSettings()
  const productQuery = usePublicProduct(slug)
  const { addItem } = useCart()
  const [selectedVariantId, setSelectedVariantId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [activeImage, setActiveImage] = useState(0)
  const [cartMessage, setCartMessage] = useState('')
  const [selected, setSelected] = useState<'add' | 'buy' | null>(null)

  const gallery = useMemo(() => {
    const product = productQuery.data
    if (!product) return [] as Array<{ url: string; alt: string }>
    const entries: Array<{ url: string; alt: string }> = []
    if (product.coverImageUrl) {
      entries.push({ url: product.coverImageUrl, alt: product.name })
    }
    for (const image of product.images ?? []) {
      if (image.imageUrl && !entries.some((entry) => entry.url === image.imageUrl)) {
        entries.push({ url: image.imageUrl, alt: image.altText || product.name })
      }
    }
    return entries
  }, [productQuery.data])

  if (!shopEnabled) {
    return (
      <div className="public-product-detail">
        <div className="public-products-state">
          <h1>The shop is paused.</h1>
          <p>Check back soon for new books and editions.</p>
          <Link className="text-link" to="/">
            <ArrowLeft aria-hidden="true" size={14} /> Return home
          </Link>
        </div>
      </div>
    )
  }

  if (productQuery.isLoading) {
    return (
      <div className="public-product-detail">
        <p className="public-products-state" role="status">
          Loading product…
        </p>
      </div>
    )
  }

  if (productQuery.isError || !productQuery.data) {
    const notFound =
      productQuery.error instanceof ApiError && productQuery.error.status === 404
    return (
      <div className="public-product-detail">
        <div className="public-products-state" role="alert">
          <h1>{notFound ? 'Product not found' : 'Product unavailable'}</h1>
          <p>
            {notFound
              ? 'This product is not published or does not exist.'
              : 'The product could not be loaded right now. Please try again later.'}
          </p>
          <Link className="text-link" to="/products">
            <ArrowLeft aria-hidden="true" size={14} /> Back to the shop
          </Link>
        </div>
      </div>
    )
  }

  const product = productQuery.data
  const isPhysical = product.productType === 'PHYSICAL'
  const activeVariants = (product.variants ?? []).filter((variant) => variant.isActive)
  const selectedVariant = activeVariants.find(
    (variant) => String(variant.id) === selectedVariantId,
  )
  const currentPrice = Number(
    selectedVariant?.priceOverride ??
      (product.isOnSale && product.effectivePrice
        ? product.effectivePrice
        : product.effectivePrice ?? product.price),
  )
  const oldPrice = selectedVariant?.priceOverride
    ? null
    : Number(product.compareAtPrice ?? product.price)
  const discounted = Boolean(oldPrice && Number.isFinite(oldPrice) && oldPrice > currentPrice)
  const discountPercent = discounted
    ? Math.round(((oldPrice! - currentPrice) / oldPrice!) * 100)
    : 0
  const stock =
    selectedVariant?.stockQuantity ?? (isPhysical ? product.stockQuantity ?? null : null)
  const unavailable =
    product.availability !== 'AVAILABLE' ||
    (typeof stock === 'number' && stock <= 0) ||
    (isPhysical && typeof product.stockQuantity === 'number' && product.stockQuantity <= 0 && !selectedVariant)
  const maxQuantity =
    typeof stock === 'number' && stock > 0 ? Math.min(20, stock) : 20

  function handleAddToCart(goToCheckout: boolean) {
    setCartMessage('')
    if (activeVariants.length > 0 && !selectedVariant) {
      setCartMessage('Choose an option first.')
      return
    }
    if (unavailable) {
      setCartMessage('This item is not available right now.')
      return
    }
    const quantityNumber = Math.min(maxQuantity, Math.max(1, Math.floor(quantity || 1)))
    addItem(
      {
        productId: product.id,
        variantId: selectedVariant?.id ?? null,
        slug: product.slug,
        name: product.name,
        variantName: selectedVariant
          ? `${selectedVariant.name}: ${selectedVariant.value}`
          : undefined,
        price: Number.isFinite(currentPrice) ? currentPrice : 0,
        imageUrl: product.coverImageUrl || gallery[0]?.url || '',
        stock: typeof stock === 'number' ? stock : null,
        pickupEnabled: product.pickupEnabled !== false,
        deliveryEnabled: product.deliveryEnabled !== false,
      },
      quantityNumber,
    )
    if (goToCheckout) {
      setSelected('buy')
      navigate('/checkout')
      return
    }
    setSelected('add')
    setCartMessage('Added to cart.')
  }

  const loginPath = `/login?next=${encodeURIComponent(`/products/${product.slug}`)}`

  return (
    <div className="product-detail-page">
      <Link className="text-link product-detail-back" to="/products">
        <ArrowLeft aria-hidden="true" size={14} /> All products
      </Link>

      <div className="product-detail-grid">
        <section className="product-gallery" aria-label="Product photos">
          {gallery.length > 0 ? (
            <>
              <div className="product-gallery-main">
                <img
                  alt={gallery[activeImage]?.alt || product.name}
                  src={gallery[activeImage]?.url}
                />
              </div>
              {gallery.length > 1 && (
                <div className="product-gallery-thumbs">
                  {gallery.map((image, index) => (
                    <button
                      aria-label={`Show photo ${index + 1}`}
                      aria-pressed={index === activeImage}
                      className={index === activeImage ? 'is-active' : ''}
                      key={`${image.url}-${index}`}
                      onClick={() => setActiveImage(index)}
                      type="button"
                    >
                      <img alt="" src={image.url} />
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="product-gallery-placeholder" aria-hidden="true">
              The Journal
            </div>
          )}
        </section>

        <section className="product-info">
          <div className="public-product-badges">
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
                {typeof stock === 'number' && stock <= 0 ? 'Sold out' : 'Unavailable'}
              </span>
            )}
          </div>
          <h1>{product.name}</h1>

          <div className="product-price-row">
            <strong className="product-price">
              {Number.isFinite(currentPrice) && currentPrice === 0 ? (
                'Free'
              ) : (
                <Money amount={currentPrice} />
              )}
            </strong>
            {discounted && (
              <>
                <s className="product-old-price">
                  <Money amount={oldPrice!} />
                </s>
                <span className="product-discount-badge">-{discountPercent}%</span>
              </>
            )}
          </div>

          {product.shortDescription && (
            <p className="product-description">{product.shortDescription}</p>
          )}
          {product.fullDescription && (
            <p className="product-description">{product.fullDescription}</p>
          )}

          {activeVariants.length > 0 && (
            <FormField label="Option" required>
              <Select
                onChange={(event) => {
                  setSelectedVariantId(event.target.value)
                  setQuantity(1)
                  setCartMessage('')
                }}
                value={selectedVariantId}
              >
                <option value="">Choose an option</option>
                {activeVariants.map((variant) => (
                  <option
                    disabled={
                      variant.stockQuantity !== null && variant.stockQuantity <= 0
                    }
                    key={variant.id}
                    value={variant.id}
                  >
                    {variant.name}: {variant.value}
                    {variant.stockQuantity !== null && variant.stockQuantity <= 0
                      ? ' (Sold out)'
                      : ''}
                  </option>
                ))}
              </Select>
            </FormField>
          )}

          <div className="product-buy-row">
            <div className="product-qty" aria-label="Quantity">
              <button
                aria-label="Decrease quantity"
                disabled={quantity <= 1}
                onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                type="button"
              >
                <Minus aria-hidden="true" size={15} />
              </button>
              <span aria-live="polite">{quantity}</span>
              <button
                aria-label="Increase quantity"
                disabled={quantity >= maxQuantity}
                onClick={() => setQuantity((value) => Math.min(maxQuantity, value + 1))}
                type="button"
              >
                <Plus aria-hidden="true" size={15} />
              </button>
            </div>
            <Button
              disabled={unavailable}
              loading={selected === 'buy'}
              onClick={() => handleAddToCart(true)}
              type="button"
              variant="primary"
            >
              Buy now
            </Button>
            <Button
              disabled={unavailable}
              loading={selected === 'add'}
              onClick={() => handleAddToCart(false)}
              type="button"
              variant="secondary"
            >
              Add to cart
            </Button>
          </div>

          {cartMessage && (
            <p className="product-cart-message" role="status">
              {cartMessage}
            </p>
          )}
          {unavailable && (
            <p className="public-product-note">
              This product is not available for purchase right now.
            </p>
          )}
          {!unavailable && !user && (
            <p className="product-signin-note">
              You will sign in or create a reader account at checkout.{' '}
              <Link
                className="text-link"
                onClick={() => rememberLoginIntent(`/products/${product.slug}`, 'checkout')}
                to={loginPath}
              >
                Sign in first
              </Link>
            </p>
          )}
        </section>
      </div>
    </div>
  )
}

export default ProductDetailPage