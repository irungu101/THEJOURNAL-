import { ArrowRight, Star } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePublicProducts } from '../features/products/productQueries'
import type { ProductType } from '../features/products/productTypes'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import Money from '../components/common/Money'
import Photo from '../components/common/Photo'
import './StudioProducts.css'

const typeLabels: Record<ProductType, string> = {
  PHYSICAL: 'Physical product',
  DIGITAL: 'Product',
  SERVICE: 'Service',
}

function ProductsPage() {
  usePageMeta('Shop — The Journal', 'Books, editions and merchandise from The Journal.')
  const { shopEnabled } = useSiteSettings()
  const productsQuery = usePublicProducts(1)
  const products = productsQuery.data?.results ?? []

  if (!shopEnabled) {
    return (
      <div className="public-products-page">
        <header className="public-products-header">
          <span className="eyebrow">Shop</span>
          <h1>The shop is paused.</h1>
          <p>We are restocking and will be back soon. Existing orders are still safe.</p>
          <Link className="button button-primary" to="/">
            Return home <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </header>
      </div>
    )
  }

  return (
    <div className="public-products-page">
      <header className="public-products-header">
        <span className="eyebrow">From the publication</span>
        <h1>Shop</h1>
        <p>
          Books, editions and merchandise from the publication.
        </p>
      </header>

      {productsQuery.isLoading ? (
        <p className="public-products-state" role="status">
          Loading products…
        </p>
      ) : productsQuery.isError ? (
        <div className="public-products-state" role="alert">
          <p>
            Products are temporarily unavailable. Please try again later.
          </p>
          <button
            className="button button-outline"
            onClick={() => void productsQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : products.length === 0 ? (
        <p className="public-products-state">
          There are no published products right now. Please check back soon.
        </p>
      ) : (
        <div className="public-products-grid">
          {products.map((product) => (
            <article className="public-product-card pe-product-card" key={product.id}>
              <Link
                aria-label={product.name}
                className="pe-product-photo"
                to={`/products/${encodeURIComponent(product.slug)}`}
              >
                <Photo
                  alt={product.name}
                  fallbackTitle={product.name}
                  ratio="portrait"
                  sizes="(min-width: 1200px) 380px, (min-width: 800px) 33vw, 100vw"
                  src={product.coverImageUrl ?? undefined}
                />
              </Link>
              <div className="public-product-card-body">
                <div className="public-product-badges">
                  <span className="public-product-badge">
                    {typeLabels[product.productType]}
                  </span>
                  {product.isFeatured && (
                    <span className="public-product-badge is-featured">
                      <Star aria-hidden="true" size={11} /> Featured
                    </span>
                  )}
                  {product.availability === 'UNAVAILABLE' && (
                    <span className="public-product-badge is-unavailable">
                      Currently unavailable
                    </span>
                  )}
                </div>
                <h2>
                  <Link to={`/products/${encodeURIComponent(product.slug)}`}>
                    {product.name}
                  </Link>
                </h2>
                <span className="public-product-meta">
                  <Money amount={product.price} currency={product.currency} />
                </span>
                {product.shortDescription && (
                  <p>{product.shortDescription}</p>
                )}
                <Link
                  className="text-link"
                  to={`/products/${encodeURIComponent(product.slug)}`}
                >
                  Product details <ArrowRight aria-hidden="true" size={14} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default ProductsPage
