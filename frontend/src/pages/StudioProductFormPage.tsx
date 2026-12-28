import {
  ArrowLeft,
  Archive,
  Eye,
  EyeOff,
  ExternalLink,
  Gift,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Star,
  Undo2,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { formatMoney } from '../lib/money'
import { editorialPhotos } from '../features/articles/photos'
import { shopApi } from '../features/cart/shopApi'
import type { PickupPoint } from '../features/cart/shopApi'
import {
  useCreateProduct,
  useCreatorProduct,
  useUpdateProduct,
} from '../features/products/productQueries'
import type {
  CreatorProduct,
  ProductAvailability,
  ProductPayload,
  ProductStatus,
  ProductType,
} from '../features/products/productTypes'
import './StudioProducts.css'

interface VariantDraft {
  key: string
  name: string
  value: string
  sku: string
  priceDiff: string
  stockQuantity: string
  isActive: boolean
}

let variantKeySeed = 0
function nextVariantKey() {
  variantKeySeed += 1
  return `option-${variantKeySeed}`
}

interface ProductFormValues {
  name: string
  slug: string
  shortDescription: string
  fullDescription: string
  productType: ProductType
  coverImageUrl: string
  price: string
  currency: string
  stockQuantity: string
  sku: string
  availability: ProductAvailability
  isFeatured: boolean
  salePrice: string
  pickupPointIds: number[]
  pickupEnabled: boolean
  deliveryEnabled: boolean
  variants: VariantDraft[]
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

const statusLabels: Record<ProductStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
}

const coverImageOptions = Object.entries(editorialPhotos).map(([key, photo]) => ({
  label: key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (letter) => letter.toUpperCase()),
  value: photo.src,
}))

function formatPrice(price: string, currency: string) {
  return formatMoney(price, currency || 'USD')
}

function initialValues(product?: CreatorProduct): ProductFormValues {
  return {
    name: product?.name ?? '',
    slug: product?.slug ?? '',
    shortDescription: product?.shortDescription ?? '',
    fullDescription: product?.fullDescription ?? '',
    productType: product?.productType ?? 'PHYSICAL',
    coverImageUrl: product?.coverImageUrl ?? '',
    price: product?.price ?? '',
    currency: product?.currency ?? 'KES',
    stockQuantity:
      product?.stockQuantity !== null && product?.stockQuantity !== undefined
        ? String(product.stockQuantity)
        : '',
    sku: product?.sku ?? '',
    availability: product?.availability ?? 'AVAILABLE',
    isFeatured: product?.isFeatured ?? false,
    salePrice: product?.salePrice ?? '',
    pickupPointIds: product?.pickupPointIds ?? [],
    pickupEnabled: product?.pickupEnabled !== false,
    deliveryEnabled: product?.deliveryEnabled !== false,
    variants: (product?.variants ?? []).map((variant) => ({
      key: nextVariantKey(),
      name: variant.name,
      value: variant.value,
      sku: variant.sku,
      priceDiff:
        variant.priceOverride !== null && variant.priceOverride !== undefined
          ? String(Number(variant.priceOverride) - Number(product?.price ?? 0))
          : '',
      stockQuantity:
        variant.stockQuantity !== null && variant.stockQuantity !== undefined
          ? String(variant.stockQuantity)
          : '',
      isActive: variant.isActive,
    })),
  }
}

function StudioProductFormPage() {
  const { id: routeId } = useParams()
  const parsedId = routeId ? Number(routeId) : undefined
  const id =
    parsedId && Number.isSafeInteger(parsedId) && parsedId > 0
      ? parsedId
      : undefined
  const productQuery = useCreatorProduct(id)

  if (routeId && !id) {
    return (
      <section className="studio-section-page" role="alert">
        <h1>Product not found.</h1>
        <Link className="studio-back-link" to="/studio/products">
          <ArrowLeft aria-hidden="true" size={15} /> Back to products
        </Link>
      </section>
    )
  }

  if (id && productQuery.isLoading) {
    return (
      <div className="studio-products-loading" role="status" aria-live="polite">
        <LoaderCircle aria-hidden="true" className="studio-spin" size={22} />
        Loading product…
      </div>
    )
  }

  if (id && (productQuery.isError || !productQuery.data)) {
    return (
      <section
        className="studio-section-page studio-products-error-panel"
        role="alert"
      >
        <h1>Unable to load this product.</h1>
        <p>
          {productQuery.error instanceof Error
            ? productQuery.error.message
            : 'The product could not be found or loaded.'}
        </p>
        <button
          className="studio-secondary-action"
          onClick={() => void productQuery.refetch()}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={15} /> Try again
        </button>
        <Link className="studio-back-link" to="/studio/products">
          <ArrowLeft aria-hidden="true" size={15} /> Back to products
        </Link>
      </section>
    )
  }

  return <ProductEditor product={productQuery.data} key={id ?? 'new'} />
}

function ProductEditor({ product }: { product?: CreatorProduct }) {
  const navigate = useNavigate()
  const createProduct = useCreateProduct()
  const updateProduct = useUpdateProduct()
  const [values, setValues] = useState<ProductFormValues>(() =>
    initialValues(product),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)
  const [pickupPoints, setPickupPoints] = useState<PickupPoint[]>([])
  const [deliveryAreaCount, setDeliveryAreaCount] = useState(0)

  useEffect(() => {
    let active = true
    shopApi
      .getPickupPoints()
      .then((points) => {
        if (active) setPickupPoints(points.filter((point) => point.is_active))
      })
      .catch(() => undefined)
    shopApi
      .getDeliveryAreas()
      .then((areas) => {
        if (active) setDeliveryAreaCount(areas.filter((area) => area.is_active).length)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  const title = product ? 'Edit product' : 'Create product'
  const status = product?.status

  function setValue<K extends keyof ProductFormValues>(
    key: K,
    value: ProductFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function addVariant() {
    setErrors((current) => {
      if (!current.variants) return current
      const next = { ...current }
      delete next.variants
      return next
    })
    setValues((current) => ({
      ...current,
      variants: [
        ...current.variants,
        {
          key: nextVariantKey(),
          name: current.variants.length > 0 ? current.variants[0].name : '',
          value: '',
          sku: '',
          priceDiff: '',
          stockQuantity: '',
          isActive: true,
        },
      ],
    }))
  }

  function updateVariant(key: string, field: 'name' | 'value' | 'sku' | 'priceDiff' | 'stockQuantity', value: string) {
    setValues((current) => ({
      ...current,
      variants: current.variants.map((row) =>
        row.key === key ? { ...row, [field]: value } : row,
      ),
    }))
  }

  function removeVariant(key: string) {
    setValues((current) => ({
      ...current,
      variants: current.variants.filter((row) => row.key !== key),
    }))
  }

  const previewDescription = useMemo(
    () =>
      values.shortDescription.trim() ||
      'Add a short description to preview how readers will see this product.',
    [values.shortDescription],
  )

  function validate(): ProductPayload | null {
    const nextErrors: Record<string, string> = {}
    if (!values.name.trim()) nextErrors.name = 'Enter a product name.'
    const numericPrice = Number(values.price)
    if (
      !values.price.trim() ||
      !Number.isFinite(numericPrice) ||
      numericPrice < 0
    ) {
      nextErrors.price = 'Enter a price of zero or more.'
    }
    let salePrice: string | null = null
    if (values.salePrice.trim()) {
      const parsedSale = Number(values.salePrice)
      if (!Number.isFinite(parsedSale) || parsedSale < 0) {
        nextErrors.salePrice = 'Enter a sale price of zero or more, or leave it empty.'
      } else {
        salePrice = parsedSale.toFixed(2)
      }
    }
    const normalizedCurrency = values.currency.trim().toUpperCase()
    if (!/^[A-Za-z]{3}$/.test(normalizedCurrency)) {
      nextErrors.currency = 'Enter a three-letter currency code.'
    }
    let stockQuantity: number | null = null
    if (values.stockQuantity.trim()) {
      const parsedStock = Number(values.stockQuantity)
      if (!Number.isSafeInteger(parsedStock) || parsedStock < 0) {
        nextErrors.stockQuantity = 'Enter a whole number of zero or more.'
      } else {
        stockQuantity = parsedStock
      }
    }
    const variants = values.variants
      .filter(
        (row) =>
          row.name.trim() || row.value.trim() || row.stockQuantity.trim() || row.priceDiff.trim(),
      )
      .map((row) => {
        const optionName = row.name.trim()
        const optionValue = row.value.trim()
        if (!optionName || !optionValue) {
          nextErrors.variants = 'Each option needs a name, such as Size, and a value, such as M.'
          return null
        }
        let stock: number | null = null
        if (row.stockQuantity.trim()) {
          const parsed = Number(row.stockQuantity)
          if (!Number.isSafeInteger(parsed) || parsed < 0) {
            nextErrors.variants = 'Option stock must be a whole number of zero or more.'
            return null
          }
          stock = parsed
        }
        let override: string | null = null
        if (row.priceDiff.trim()) {
          const diff = Number(row.priceDiff)
          if (!Number.isFinite(diff)) {
            nextErrors.variants = 'Option price difference must be a number.'
            return null
          }
          const finalPrice = numericPrice + diff
          if (finalPrice < 0) {
            nextErrors.variants = 'Option price cannot be less than zero.'
            return null
          }
          override = finalPrice.toFixed(2)
        }
        return {
          name: optionName,
          value: optionValue,
          sku: row.sku.trim(),
          priceOverride: override,
          stockQuantity: stock,
          isActive: row.isActive,
        }
      })
    if (nextErrors.variants) {
      setErrors(nextErrors)
      return null
    }
    if (
      !values.pickupEnabled &&
      !values.deliveryEnabled &&
      product?.status === 'PUBLISHED'
    ) {
      nextErrors.pickupEnabled = 'Turn on pickup or delivery before publishing this product.'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return null

    return {
      name: values.name.trim(),
      slug: values.slug.trim(),
      shortDescription: values.shortDescription.trim(),
      fullDescription: values.fullDescription.trim(),
      productType: values.productType,
      coverImageUrl: values.coverImageUrl.trim(),
      price: numericPrice.toFixed(2),
      currency: normalizedCurrency,
      ...(stockQuantity !== null ? { stockQuantity } : {}),
      sku: values.sku.trim(),
      availability: values.availability,
      status: product?.status ?? 'DRAFT',
      isFeatured: values.isFeatured,
      ...(salePrice !== null ? { salePrice } : {}),
      pickupEnabled: values.pickupEnabled,
      deliveryEnabled: values.deliveryEnabled,
      ...(pickupPoints.length > 0 ? { pickupPointIds: values.pickupPointIds } : {}),
      ...(variants.length > 0 || (product?.variants?.length ?? 0) > 0
        ? { variants: variants.filter((row): row is NonNullable<typeof row> => row !== null) }
        : {}),
    }
  }

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    setSubmitError('')
    setSuccessMessage('')
    const payload = validate()
    if (!payload) {
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(
          '[aria-invalid="true"], .studio-product-field-error',
        )
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      })
      return
    }

    setIsSaving(true)
    try {
      if (product) {
        await updateProduct.mutateAsync({ id: product.id, payload })
        setSuccessMessage('Product saved.')
      } else {
        const created = await createProduct.mutateAsync({
          ...payload,
          status: 'DRAFT',
        })
        navigate(`/studio/products/${created.id}/edit`, { replace: true })
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message)
        if (Object.keys(error.fieldErrors).length > 0) {
          const mappedErrors: Record<string, string> = {}
          for (const [key, value] of Object.entries(
            error.fieldErrors,
          )) {
            const camelKey = key.replace(/_([a-z])/g, (_, letter) =>
              letter.toUpperCase(),
            )
            mappedErrors[camelKey] = value
          }
          setErrors((current) => ({ ...current, ...mappedErrors }))
        }
      } else {
        setSubmitError('The product could not be saved.')
      }
    } finally {
      setIsSaving(false)
    }
  }

  async function applyChange(
    payload: Partial<ProductPayload>,
    successMessageText: string,
    confirmMessage?: string,
  ) {
    if (!product) return
    if (confirmMessage && !window.confirm(confirmMessage)) return
    setSubmitError('')
    setSuccessMessage('')
    setIsUpdating(true)
    try {
      await updateProduct.mutateAsync({ id: product.id, payload })
      setSuccessMessage(successMessageText)
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message)
        if (Object.keys(error.fieldErrors).length > 0) {
          const mappedErrors: Record<string, string> = {}
          for (const [key, value] of Object.entries(
            error.fieldErrors,
          )) {
            const camelKey = key.replace(/_([a-z])/g, (_, letter) =>
              letter.toUpperCase(),
            )
            mappedErrors[camelKey] = value
          }
          setErrors((current) => ({ ...current, ...mappedErrors }))
        }
      } else {
        setSubmitError('The product could not be updated.')
      }
    } finally {
      setIsUpdating(false)
    }
  }

  function changeStatus(nextStatus: ProductStatus) {
    if (!product) return
    if (nextStatus === 'ARCHIVED') {
      return applyChange(
        { status: nextStatus },
        'Product archived.',
        `Archive “${product.name}”? It will leave the public products page.`,
      )
    }
    if (nextStatus === 'PUBLISHED') {
      return applyChange({ status: nextStatus }, 'Product published.')
    }
    if (nextStatus === 'DRAFT' && product.status === 'PUBLISHED') {
      return applyChange(
        { status: nextStatus },
        'Product moved to draft.',
        `Unpublish “${product.name}”? Readers will no longer see it.`,
      )
    }
    return applyChange({ status: nextStatus }, 'Product moved to draft.')
  }

  return (
    <section
      aria-labelledby="studio-page-title"
      className="studio-section-page studio-products-page"
    >
      <header className="studio-page-heading studio-products-heading">
        <div>
          <span className="studio-eyebrow">Products</span>
          <h1 id="studio-page-title">{title}</h1>
          <p>
            {product
              ? 'Update the product details and control publication, availability and featured status.'
              : 'Add the details of your product. You can save it as a draft and publish it when ready.'}
          </p>
        </div>
        <Link className="studio-back-link" to="/studio/products">
          <ArrowLeft aria-hidden="true" size={15} /> Back to products
        </Link>
      </header>

      {product && (
        <div className="studio-product-form-actions">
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
          {status === 'PUBLISHED' && (
            <>
              <a
                className="studio-secondary-action"
                href={`/products/${encodeURIComponent(product.slug)}`}
                rel="noreferrer"
                target="_blank"
              >
                <ExternalLink aria-hidden="true" size={15} /> Public page
              </a>
              <button
                className="studio-secondary-action"
                disabled={isUpdating}
                onClick={() => void changeStatus('DRAFT')}
                type="button"
              >
                <Undo2 aria-hidden="true" size={15} /> Unpublish product
              </button>
              <button
                className="studio-secondary-action"
                disabled={isUpdating}
                onClick={() => void changeStatus('ARCHIVED')}
                type="button"
              >
                <Archive aria-hidden="true" size={15} /> Archive product
              </button>
            </>
          )}
          {status === 'ARCHIVED' && (
            <button
              className="studio-secondary-action"
              disabled={isUpdating}
              onClick={() => void changeStatus('DRAFT')}
              type="button"
            >
              <RotateCcw aria-hidden="true" size={15} /> Restore draft
            </button>
          )}
          <button
            className="studio-secondary-action"
            disabled={isUpdating}
            onClick={() =>
              void applyChange(
                {
                  availability:
                    product.availability === 'AVAILABLE'
                      ? 'UNAVAILABLE'
                      : 'AVAILABLE',
                },
                product.availability === 'AVAILABLE'
                  ? 'Product marked unavailable.'
                  : 'Product marked available.',
              )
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
            disabled={isUpdating}
            onClick={() =>
              void applyChange(
                { isFeatured: !product.isFeatured },
                product.isFeatured ? 'Product unfeatured.' : 'Product featured.',
              )
            }
            type="button"
          >
            <Star aria-hidden="true" size={15} />
            {product.isFeatured ? 'Unfeature' : 'Feature'}
          </button>
        </div>
      )}

      {submitError && (
        <p className="studio-product-form-error" role="alert">
          {submitError}
        </p>
      )}
      {Object.keys(errors).length > 0 && (
        <div className="studio-form-validation-summary" role="alert">
          <p>Check these fields before saving:</p>
          <ul>
            {Object.keys(errors).map((field) => (
              <li key={field}>
                {field
                  .replace(/([A-Z])/g, ' $1')
                  .replace(/^./, (letter) => letter.toUpperCase())}
              </li>
            ))}
          </ul>
        </div>
      )}
      <StudioSuccessNotice
        notice={successMessage ? { message: successMessage } : null}
        onDismiss={() => setSuccessMessage('')}
      />

      <form className="studio-product-form" noValidate onSubmit={handleSubmit}>
        <section className="studio-product-form-panel">
          <h2>Product details</h2>
          <div className="studio-product-form-grid">
            <label className="studio-product-field is-wide">
              <span>Name</span>
              <input
                aria-invalid={Boolean(errors.name)}
                onChange={(event) => setValue('name', event.target.value)}
                required
                type="text"
                value={values.name}
              />
              {errors.name && (
                <span className="studio-product-field-error">{errors.name}</span>
              )}
            </label>
            <label className="studio-product-field">
              <span>Slug</span>
              <input
                onChange={(event) => setValue('slug', event.target.value)}
                placeholder="Generated from the name if left blank"
                type="text"
                value={values.slug}
              />
            </label>
            <label className="studio-product-field">
              <span>Product type</span>
              <select
                onChange={(event) =>
                  setValue('productType', event.target.value as ProductType)
                }
                value={values.productType}
              >
                {Object.entries(typeLabels)
                  .filter(([value]) => value !== 'DIGITAL')
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="studio-product-field is-wide">
              <span>Short description</span>
              <textarea
                onChange={(event) =>
                  setValue('shortDescription', event.target.value)
                }
                rows={2}
                value={values.shortDescription}
              />
            </label>
            <label className="studio-product-field is-wide">
              <span>Full description</span>
              <textarea
                onChange={(event) =>
                  setValue('fullDescription', event.target.value)
                }
                rows={5}
                value={values.fullDescription}
              />
            </label>
            <label className="studio-product-field">
              <span>Cover image URL</span>
              <input
                onChange={(event) =>
                  setValue('coverImageUrl', event.target.value)
                }
                placeholder="https://… or /images/editorial/photos/…"
                type="text"
                value={values.coverImageUrl}
              />
            </label>
            <label className="studio-product-field">
              <span>Choose an image from the editorial library</span>
              <select
                onChange={(event) => {
                  if (event.target.value) {
                    setValue('coverImageUrl', event.target.value)
                  }
                }}
                value={
                  coverImageOptions.some(
                    (option) => option.value === values.coverImageUrl,
                  )
                    ? values.coverImageUrl
                    : ''
                }
              >
                <option value="">Choose an image</option>
                {coverImageOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-product-field">
              <span>Price</span>
              <input
                aria-invalid={Boolean(errors.price)}
                inputMode="decimal"
                onChange={(event) => setValue('price', event.target.value)}
                placeholder="0.00"
                required
                type="text"
                value={values.price}
              />
              {errors.price && (
                <span className="studio-product-field-error">
                  {errors.price}
                </span>
              )}
            </label>
            <label className="studio-product-field">
              <span>Sale price (optional)</span>
              <input
                aria-invalid={Boolean(errors.salePrice)}
                inputMode="decimal"
                onChange={(event) => setValue('salePrice', event.target.value)}
                placeholder="Leave empty when not on sale"
                type="text"
                value={values.salePrice}
              />
              {errors.salePrice && (
                <span className="studio-product-field-error">{errors.salePrice}</span>
              )}
              <small>Shown next to the normal price while the sale is on.</small>
            </label>
            <label className="studio-product-field">
              <span>Currency</span>
              <input
                aria-invalid={Boolean(errors.currency)}
                maxLength={3}
                onChange={(event) => setValue('currency', event.target.value)}
                required
                type="text"
                value={values.currency}
              />
              {errors.currency && (
                <span className="studio-product-field-error">
                  {errors.currency}
                </span>
              )}
            </label>
            <label className="studio-product-field">
              <span>Stock quantity (physical products)</span>
              <input
                aria-invalid={Boolean(errors.stockQuantity)}
                inputMode="numeric"
                onChange={(event) =>
                  setValue('stockQuantity', event.target.value)
                }
                placeholder="0"
                type="number"
                value={values.stockQuantity}
              />
              {errors.stockQuantity && (
                <span className="studio-product-field-error">
                  {errors.stockQuantity}
                </span>
              )}
            </label>
            <label className="studio-product-field">
              <span>Reference or SKU</span>
              <input
                onChange={(event) => setValue('sku', event.target.value)}
                placeholder="Optional"
                type="text"
                value={values.sku}
              />
            </label>
            <details className="studio-product-field is-wide studio-product-options">
              <summary>Options (optional)</summary>
              <p className="studio-product-options-hint">
                Add choices such as Size (S, M, L) or Colour. Buyers must pick one
                option before they add the product to the cart. Leave stock empty
                to use the main stock count, and leave the price difference empty
                to use the normal price.
              </p>
              {errors.variants && (
                <span className="studio-product-field-error" role="alert">
                  {errors.variants}
                </span>
              )}
              <div className="studio-product-variant-list">
                {values.variants.map((row, index) => (
                  <div className="studio-product-variant-row" key={row.key}>
                    <label>
                      <span>Option name</span>
                      <input
                        aria-label={`Option ${index + 1} name`}
                        onChange={(event) => updateVariant(row.key, 'name', event.target.value)}
                        placeholder="Size"
                        type="text"
                        value={row.name}
                      />
                    </label>
                    <label>
                      <span>Value</span>
                      <input
                        aria-label={`Option ${index + 1} value`}
                        onChange={(event) => updateVariant(row.key, 'value', event.target.value)}
                        placeholder="M"
                        type="text"
                        value={row.value}
                      />
                    </label>
                    <label>
                      <span>Stock (optional)</span>
                      <input
                        aria-label={`Option ${index + 1} stock`}
                        inputMode="numeric"
                        onChange={(event) =>
                          updateVariant(row.key, 'stockQuantity', event.target.value)
                        }
                        placeholder="0"
                        type="number"
                        value={row.stockQuantity}
                      />
                    </label>
                    <label>
                      <span>Price difference (optional)</span>
                      <input
                        aria-label={`Option ${index + 1} price difference`}
                        inputMode="decimal"
                        onChange={(event) =>
                          updateVariant(row.key, 'priceDiff', event.target.value)
                        }
                        placeholder="0"
                        type="text"
                        value={row.priceDiff}
                      />
                    </label>
                    <button
                      aria-label={`Remove option ${index + 1}`}
                      className="studio-secondary-action"
                      onClick={() => removeVariant(row.key)}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <button
                className="studio-secondary-action"
                onClick={addVariant}
                type="button"
              >
                <Star aria-hidden="true" size={14} /> Add option
              </button>
            </details>
            <fieldset className="studio-product-field is-wide studio-product-pickup">
              <legend>How customers get this</legend>
              <p className="studio-product-options-hint">
                Turn on at least one way for customers to receive this product.
              </p>
              <div className="studio-product-fulfilment-switches">
                <label>
                  <input
                    checked={values.pickupEnabled}
                    onChange={(event) => setValue('pickupEnabled', event.target.checked)}
                    type="checkbox"
                  />
                  <span>
                    <strong>Pickup</strong> · customers collect it from you.
                  </span>
                </label>
                <label>
                  <input
                    checked={values.deliveryEnabled}
                    onChange={(event) => setValue('deliveryEnabled', event.target.checked)}
                    type="checkbox"
                  />
                  <span>
                    <strong>Delivery</strong> · we deliver using the delivery area fees.
                  </span>
                </label>
              </div>
              {errors.pickupEnabled && (
                <p className="studio-product-field-error" role="alert">
                  {errors.pickupEnabled}
                </p>
              )}
              {values.pickupEnabled && pickupPoints.length > 0 && (
                <>
                  <p className="studio-product-options-hint">
                    Tick the pickup points that can supply this product. Leave all
                    unticked to offer it at every pickup point.
                  </p>
                  <ul>
                    {pickupPoints.map((point) => (
                      <li key={point.id}>
                        <label>
                          <input
                            checked={values.pickupPointIds.includes(point.id)}
                            onChange={(event) =>
                              setValue(
                                'pickupPointIds',
                                event.target.checked
                                  ? [...values.pickupPointIds, point.id]
                                  : values.pickupPointIds.filter((value) => value !== point.id),
                              )
                            }
                            type="checkbox"
                          />
                          <span>
                            <strong>{point.name}</strong> · {point.address}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="studio-product-options-hint" role="status">
                {[
                  values.pickupEnabled
                    ? values.pickupPointIds.length === 0
                      ? 'Pickup at all pickup points.'
                      : `Pickup at ${pickupPoints
                          .filter((point) => values.pickupPointIds.includes(point.id))
                          .map((point) => point.name)
                          .join(', ') || 'selected pickup points'}.`
                    : '',
                  values.deliveryEnabled
                    ? `Delivery to ${deliveryAreaCount} area${deliveryAreaCount === 1 ? '' : 's'}.`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ') || 'Turn on pickup or delivery before publishing.'}
              </p>
            </fieldset>
            <label className="studio-product-field">
              <span>Availability</span>
              <select
                onChange={(event) =>
                  setValue(
                    'availability',
                    event.target.value as ProductAvailability,
                  )
                }
                value={values.availability}
              >
                {Object.entries(availabilityLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-product-checkbox is-wide">
              <input
                checked={values.isFeatured}
                onChange={(event) =>
                  setValue('isFeatured', event.target.checked)
                }
                type="checkbox"
              />
              Feature this product on the public products page
            </label>
          </div>
          <div className="studio-form-actionbar studio-product-form-actionbar">
            {product && status === 'DRAFT' && (
              <button
                className="studio-primary-action"
                disabled={isUpdating}
                onClick={() => void changeStatus('PUBLISHED')}
                type="button"
              >
                <Send aria-hidden="true" size={15} /> Publish product
              </button>
            )}
            <button
              className="studio-primary-action"
              disabled={isSaving}
              type="submit"
            >
              {isSaving ? (
                <LoaderCircle aria-hidden="true" size={15} />
              ) : (
                <Save aria-hidden="true" size={15} />
              )}
              {product ? 'Save changes' : 'Save draft'}
            </button>
            <Link className="studio-secondary-action" to="/studio/products">
              Cancel
            </Link>
          </div>
        </section>
      </form>

      <section
        aria-labelledby="studio-product-preview-title"
        className="studio-product-preview"
      >
        <h2 id="studio-product-preview-title">Product preview</h2>
        <div className="studio-product-preview-card">
          {values.coverImageUrl ? (
            <img
              alt=""
              className="studio-product-preview-cover"
              src={values.coverImageUrl}
            />
          ) : (
            <div className="studio-product-preview-cover studio-product-preview-placeholder">
              <Gift aria-hidden="true" size={26} />
            </div>
          )}
          <div>
            <span className="studio-eyebrow">
              {typeLabels[values.productType]}
            </span>
            <h3>{values.name.trim() || 'Untitled product'}</h3>
            <p>{previewDescription}</p>
            <div className="studio-product-preview-details">
              <span>
                {formatPrice(values.price, values.currency)}
              </span>
              <span>{availabilityLabels[values.availability]}</span>
              {values.sku.trim() && <span>SKU: {values.sku.trim()}</span>}
              {values.isFeatured && (
                <span>
                  <Star aria-hidden="true" size={13} /> Featured product
                </span>
              )}
            </div>
            {product?.status === 'PUBLISHED' && (
              <a
                className="studio-secondary-action"
                href={`/products/${encodeURIComponent(product.slug)}`}
                rel="noreferrer"
                target="_blank"
              >
                <ExternalLink aria-hidden="true" size={15} /> Open public page
              </a>
            )}
          </div>
        </div>
      </section>
    </section>
  )
}

export default StudioProductFormPage
