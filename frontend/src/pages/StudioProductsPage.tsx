import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus2,
  Gift,
  LoaderCircle,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Star,
  Undo2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { formatMoney } from '../lib/money'
import {
  useCreatorProducts,
  useUpdateProduct,
} from '../features/products/productQueries'
import type {
  CreatorProduct,
  ProductAvailability,
  ProductPayload,
  ProductStatus,
  ProductType,
} from '../features/products/productTypes'
import { StudioShopTabs } from '../features/cart/StudioShopTabs'
import './StudioProducts.css'
import './StudioShop.css'

const pageSize = 12

const statusLabels: Record<ProductStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
}

const typeLabels: Record<ProductType, string> = {
  PHYSICAL: 'Physical product',
  DIGITAL: 'Product',
  SERVICE: 'Service',
}

const availabilityLabels: Record<ProductAvailability, string> = {
  AVAILABLE: 'Available',
  UNAVAILABLE: 'Unavailable',
}

function formatPrice(price: string, currency: string) {
  return formatMoney(price, currency)
}

function StudioProductsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<ProductStatus | ''>('')
  const [productType, setProductType] = useState<ProductType | ''>('')
  const [availability, setAvailability] = useState<ProductAvailability | ''>('')
  const [featured, setFeatured] = useState<'true' | 'false' | ''>('')
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState('')
  const [pendingProductId, setPendingProductId] = useState<number | null>(null)
  const [stockDrafts, setStockDrafts] = useState<Record<number, string>>({})
  const updateProduct = useUpdateProduct()

  const filters = useMemo(
    () => ({
      search: search.trim() || undefined,
      status,
      availability,
      productType,
      featured,
      page,
      pageSize,
    }),
    [availability, featured, page, productType, search, status],
  )
  const productsQuery = useCreatorProducts(filters)
  const response = productsQuery.data
  const products = response?.results ?? []
  const totalPages = Math.max(1, Math.ceil((response?.count ?? 0) / pageSize))
  const hasActiveFilters = Boolean(
    search.trim() || status || productType || availability || featured,
  )

  async function applyChange(
    product: CreatorProduct,
    payload: Partial<ProductPayload>,
    confirmMessage?: string,
  ) {
    if (confirmMessage && !window.confirm(confirmMessage)) return
    setActionError('')
    setPendingProductId(product.id)
    try {
      await updateProduct.mutateAsync({ id: product.id, payload })
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : 'The product could not be updated.',
      )
    } finally {
      setPendingProductId(null)
    }
  }

  function changeStatus(product: CreatorProduct, nextStatus: ProductStatus) {
    let confirmMessage: string | undefined
    if (nextStatus === 'ARCHIVED') {
      confirmMessage = `Archive “${product.name}”? It will leave the public products page.`
    } else if (nextStatus === 'DRAFT' && product.status === 'PUBLISHED') {
      confirmMessage = `Unpublish “${product.name}”? Readers will no longer see it.`
    }
    return applyChange(product, { status: nextStatus }, confirmMessage)
  }

  return (
    <section
      aria-labelledby="studio-page-title"
      className="studio-section-page studio-products-page"
    >
      <header className="studio-page-heading studio-products-heading">
        <div>
          <span className="studio-eyebrow">Products</span>
          <h1 id="studio-page-title">Products</h1>
          <p>
            Manage books, merchandise and editions. Publish them when ready,
            mark them available and feature your best offerings.
          </p>
        </div>
        <Link className="studio-primary-action" to="/studio/products/new">
          <FilePlus2 aria-hidden="true" size={17} />
          Create product
        </Link>
      </header>

      <StudioShopTabs />

      <div
        aria-label="Product filters"
        className="studio-products-filters"
        role="group"
      >
        <label className="studio-products-search">
          <Search aria-hidden="true" size={17} />
          <span className="sr-only">Search products</span>
          <input
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder="Search products"
            type="search"
            value={search}
          />
        </label>
        <label>
          <span>Status</span>
          <select
            onChange={(event) => {
              setStatus(event.target.value as ProductStatus | '')
              setPage(1)
            }}
            value={status}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Product type</span>
          <select
            onChange={(event) => {
              setProductType(event.target.value as ProductType | '')
              setPage(1)
            }}
            value={productType}
          >
            <option value="">All product types</option>
            {Object.entries(typeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Availability</span>
          <select
            onChange={(event) => {
              setAvailability(event.target.value as ProductAvailability | '')
              setPage(1)
            }}
            value={availability}
          >
            <option value="">All availability</option>
            {Object.entries(availabilityLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Featured</span>
          <select
            onChange={(event) => {
              setFeatured(event.target.value as 'true' | 'false' | '')
              setPage(1)
            }}
            value={featured}
          >
            <option value="">All products</option>
            <option value="true">Featured only</option>
            <option value="false">Not featured</option>
          </select>
        </label>
      </div>

      {actionError && (
        <p className="studio-products-error" role="alert">
          {actionError}
        </p>
      )}

      {productsQuery.isLoading ? (
        <div
          aria-live="polite"
          className="studio-products-loading"
          role="status"
        >
          <LoaderCircle aria-hidden="true" className="studio-spin" size={22} />
          Loading publication products…
        </div>
      ) : productsQuery.isError ? (
        <div className="studio-products-error-panel" role="alert">
          <h2>Products are unavailable.</h2>
          <p>
            {productsQuery.error instanceof ApiError
              ? productsQuery.error.message
              : 'The products service could not be reached.'}
          </p>
          <button
            className="studio-secondary-action"
            disabled={productsQuery.isFetching}
            onClick={() => void productsQuery.refetch()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Try again
          </button>
        </div>
      ) : products.length === 0 ? (
        <div className="studio-products-empty">
          <Gift aria-hidden="true" size={26} />
          <h2>
            {hasActiveFilters
              ? 'No products match these filters.'
              : 'No products yet.'}
          </h2>
          <p>
            {hasActiveFilters
              ? 'Try a different search word or filter.'
              : 'Create a product to start showcasing your books, merchandise or services.'}
          </p>
          {!hasActiveFilters && (
            <Link className="studio-secondary-action" to="/studio/products/new">
              <FilePlus2 aria-hidden="true" size={16} /> Create a product
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="studio-products-results">
            <span>
              {response?.count ?? 0}{' '}
              {response?.count === 1 ? 'product' : 'products'}
            </span>
            <span>Sorted by most recently updated</span>
          </div>
          <section
            aria-label="Publication products"
            className="studio-products-list"
          >
            {products.map((product) => {
              const isPending = pendingProductId === product.id
              return (
                <article className="studio-product-card" key={product.id}>
                  <div className="studio-product-cover">
                    {product.coverImageUrl ? (
                      <img alt="" src={product.coverImageUrl} />
                    ) : (
                      <Gift aria-hidden="true" size={24} />
                    )}
                  </div>
                  <div className="studio-product-main">
                    <div className="studio-product-title-line">
                      <h2>
                        <Link to={`/studio/products/${product.id}/edit`}>
                          {product.name}
                        </Link>
                      </h2>
                      <span
                        className={`studio-product-status is-${product.status.toLowerCase()}`}
                      >
                        {statusLabels[product.status]}
                      </span>
                      <span
                        className={`studio-product-availability is-${product.availability.toLowerCase()}`}
                      >
                        {availabilityLabels[product.availability]}
                      </span>
                      {product.isFeatured && (
                        <span className="studio-product-featured">
                          <Star aria-hidden="true" size={12} /> Featured
                        </span>
                      )}
                    </div>
                    <p className="studio-product-meta">
                      <span>{typeLabels[product.productType]}</span>
                      <span>
                        {formatPrice(product.price, product.currency)}
                      </span>
                      {product.sku && <span>SKU: {product.sku}</span>}
                    </p>
                    <p className="studio-product-description">
                      {product.shortDescription ||
                        product.fullDescription ||
                        'No description has been added yet.'}
                    </p>
                    <div
                      aria-label={`${product.name} actions`}
                      className="studio-product-actions"
                    >
                      {product.productType !== 'DIGITAL' && (
                        <span className="studio-shop-quick-stock">
                          <label htmlFor={`stock-${product.id}`}>Stock</label>
                          <input
                            aria-label={`Stock for ${product.name}`}
                            id={`stock-${product.id}`}
                            inputMode="numeric"
                            onChange={(event) =>
                              setStockDrafts((current) => ({
                                ...current,
                                [product.id]: event.target.value,
                              }))
                            }
                            placeholder="—"
                            type="number"
                            value={
                              stockDrafts[product.id] ??
                              (product.stockQuantity === null ||
                              product.stockQuantity === undefined
                                ? ''
                                : String(product.stockQuantity))
                            }
                          />
                          <button
                            className="studio-secondary-action"
                            disabled={
                              isPending ||
                              stockDrafts[product.id] === undefined ||
                              !/^\d+$/.test(stockDrafts[product.id] ?? '')
                            }
                            onClick={() => {
                              const next = Number(stockDrafts[product.id])
                              void applyChange(product, { stockQuantity: next }).then(() => {
                                setStockDrafts((current) => {
                                  const copy = { ...current }
                                  delete copy[product.id]
                                  return copy
                                })
                              })
                            }}
                            type="button"
                          >
                            Save stock
                          </button>
                        </span>
                      )}
                      <Link
                        className="studio-secondary-action"
                        to={`/studio/products/${product.id}/edit`}
                      >
                        <Pencil aria-hidden="true" size={15} /> Edit
                      </Link>
                      {product.status === 'PUBLISHED' && (
                        <a
                          className="studio-secondary-action"
                          href={`/products/${encodeURIComponent(product.slug)}`}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <ExternalLink aria-hidden="true" size={15} /> Public
                          page
                        </a>
                      )}
                      {product.status === 'DRAFT' && (
                        <button
                          className="studio-primary-action"
                          disabled={isPending}
                          onClick={() => void changeStatus(product, 'PUBLISHED')}
                          type="button"
                        >
                          {isPending ? (
                            <LoaderCircle aria-hidden="true" size={15} />
                          ) : (
                            <Send aria-hidden="true" size={15} />
                          )}
                          Publish
                        </button>
                      )}
                      {product.status === 'PUBLISHED' && (
                        <>
                          <button
                            className="studio-secondary-action"
                            disabled={isPending}
                            onClick={() => void changeStatus(product, 'DRAFT')}
                            type="button"
                          >
                            <Undo2 aria-hidden="true" size={15} />
                            Unpublish
                          </button>
                          <button
                            className="studio-secondary-action"
                            disabled={isPending}
                            onClick={() =>
                              void changeStatus(product, 'ARCHIVED')
                            }
                            type="button"
                          >
                            <Archive aria-hidden="true" size={15} />
                            Archive
                          </button>
                        </>
                      )}
                      {product.status === 'ARCHIVED' && (
                        <button
                          className="studio-secondary-action"
                          disabled={isPending}
                          onClick={() => void changeStatus(product, 'DRAFT')}
                          type="button"
                        >
                          <RotateCcw aria-hidden="true" size={15} />
                          Restore draft
                        </button>
                      )}
                      <button
                        className="studio-secondary-action"
                        disabled={isPending}
                        onClick={() =>
                          void applyChange(product, {
                            availability:
                              product.availability === 'AVAILABLE'
                                ? 'UNAVAILABLE'
                                : 'AVAILABLE',
                          })
                        }
                        type="button"
                      >
                        {product.availability === 'AVAILABLE' ? (
                          <EyeOff aria-hidden="true" size={15} />
                        ) : (
                          <Eye aria-hidden="true" size={15} />
                        )}
                        {product.availability === 'AVAILABLE'
                          ? 'Mark unavailable'
                          : 'Mark available'}
                      </button>
                      <button
                        className="studio-secondary-action"
                        disabled={isPending}
                        onClick={() =>
                          void applyChange(product, {
                            isFeatured: !product.isFeatured,
                          })
                        }
                        type="button"
                      >
                        <Star aria-hidden="true" size={15} />
                        {product.isFeatured ? 'Unfeature' : 'Feature'}
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
          {totalPages > 1 && (
            <nav
              aria-label="Product list pages"
              className="studio-products-pagination"
            >
              <button
                className="studio-secondary-action"
                disabled={page <= 1 || productsQuery.isFetching}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                type="button"
              >
                <ChevronLeft aria-hidden="true" size={16} /> Previous
              </button>
              <span>
                Page {page} of {totalPages}
              </span>
              <button
                className="studio-secondary-action"
                disabled={page >= totalPages || productsQuery.isFetching}
                onClick={() =>
                  setPage((current) => Math.min(totalPages, current + 1))
                }
                type="button"
              >
                Next <ChevronRight aria-hidden="true" size={16} />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}

export default StudioProductsPage
