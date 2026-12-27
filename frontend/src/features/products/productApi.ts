import { getJson, patchJson, postJson } from '../auth/apiClient'
import type {
  CreatorProduct,
  ProductAvailability,
  ProductFilters,
  ProductPage,
  ProductCheckoutInitialization,
  ProductCheckoutPayload,
  ProductOrder,
  ProductOrderVerification,
  ProductPayload,
  ProductStatus,
  ProductType,
  PublicProduct,
} from './productTypes'

interface ProductResponse {
  id: number
  name: string
  slug: string
  short_description: string
  full_description: string
  product_type: ProductType
  cover_image_url: string
  price: string
  currency: string
  stock_quantity?: number | null
  digital_delivery_url?: string
  sku: string
  availability: ProductAvailability
  status?: ProductStatus
  is_featured: boolean
  sale_price?: string | null
  pickup_point_ids?: number[]
  pickup_enabled?: boolean
  delivery_enabled?: boolean
  variants?: Array<{
    id: number
    name: string
    value: string
    sku: string
    price_override: string | null
    stock_quantity: number | null
    is_active: boolean
  }>
  published_at: string | null
  created_at?: string
  updated_at?: string
}

interface PageResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value))
    }
  }
  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

function toCreatorProduct(product: ProductResponse): CreatorProduct {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    shortDescription: product.short_description,
    fullDescription: product.full_description,
    productType: product.product_type,
    coverImageUrl: product.cover_image_url,
    price: product.price,
    currency: product.currency,
    stockQuantity: product.stock_quantity ?? null,
    digitalDeliveryUrl: product.digital_delivery_url ?? '',
    sku: product.sku,
    availability: product.availability,
    status: product.status ?? 'DRAFT',
    isFeatured: product.is_featured,
    salePrice: product.sale_price ?? null,
    pickupPointIds: product.pickup_point_ids ?? [],
    pickupEnabled: product.pickup_enabled !== false,
    deliveryEnabled: product.delivery_enabled !== false,
    variants: (product.variants ?? []).map((variant) => ({
      name: variant.name,
      value: variant.value,
      sku: variant.sku ?? '',
      priceOverride: variant.price_override ?? null,
      stockQuantity: variant.stock_quantity ?? null,
      isActive: variant.is_active !== false,
    })),
    publishedAt: product.published_at,
    createdAt: product.created_at ?? '',
    updatedAt: product.updated_at ?? '',
  }
}

interface PublicProductExtras {
  category_name?: string
  category_slug?: string
  sale_price?: string | null
  compare_at_price?: string | null
  effective_price?: string
  is_on_sale?: boolean
  variants?: Array<{
    id: number
    name: string
    value: string
    sku: string
    price_override: string | null
    stock_quantity: number | null
    is_active: boolean
  }>
  images?: Array<{ id: number; image_url: string; alt_text: string }>
}

function toPublicProduct(input: ProductResponse): PublicProduct {
  const product = input as ProductResponse & PublicProductExtras
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    shortDescription: product.short_description,
    fullDescription: product.full_description,
    productType: product.product_type,
    coverImageUrl: product.cover_image_url,
    price: product.price,
    currency: product.currency,
    stockQuantity: product.stock_quantity ?? null,
    sku: product.sku,
    availability: product.availability,
    isFeatured: product.is_featured,
    publishedAt: product.published_at,
    categoryName: product.category_name ?? '',
    categorySlug: product.category_slug ?? '',
    salePrice: product.sale_price ?? null,
    compareAtPrice: product.compare_at_price ?? null,
    effectivePrice: product.effective_price ?? product.price,
    isOnSale: Boolean(product.is_on_sale),
    pickupEnabled: product.pickup_enabled !== false,
    deliveryEnabled: product.delivery_enabled !== false,
    variants: (product.variants ?? []).map((variant) => ({
      id: variant.id,
      name: variant.name,
      value: variant.value,
      sku: variant.sku,
      priceOverride: variant.price_override ?? null,
      stockQuantity: variant.stock_quantity ?? null,
      isActive: variant.is_active,
    })),
    images: (product.images ?? []).map((image) => ({
      id: image.id,
      imageUrl: image.image_url,
      altText: image.alt_text ?? '',
    })),
  }
}

interface ProductOrderResponse {
  id: number
  product: number
  product_slug: string
  product_name: string
  product_type: ProductType
  quantity: number
  unit_price: string
  amount: string
  currency: string
  status: ProductOrder['status']
  transaction_reference: string
  digital_delivery_url: string
  fulfilment_status: string
  recipient_name: string
  phone: string
  address_line_1: string
  address_line_2: string
  city: string
  region: string
  postal_code: string
  country: string
  payment_fees: string
  purchased_at: string | null
  created_at: string
}

function toProductOrder(order: ProductOrderResponse): ProductOrder {
  return {
    id: order.id,
    productId: order.product,
    productSlug: order.product_slug,
    productName: order.product_name,
    productType: order.product_type,
    quantity: order.quantity,
    unitPrice: order.unit_price,
    amount: order.amount,
    currency: order.currency,
    status: order.status,
    transactionReference: order.transaction_reference,
    digitalDeliveryUrl: order.digital_delivery_url,
    fulfilmentStatus: order.fulfilment_status,
    recipientName: order.recipient_name,
    phone: order.phone,
    addressLine1: order.address_line_1,
    addressLine2: order.address_line_2,
    city: order.city,
    region: order.region,
    postalCode: order.postal_code,
    country: order.country,
    paymentFees: order.payment_fees,
    purchasedAt: order.purchased_at,
    createdAt: order.created_at,
  }
}

function toProductPayload(payload: Partial<ProductPayload>): Record<string, unknown> {
  const fieldNames: Record<keyof ProductPayload, string> = {
    name: 'name',
    slug: 'slug',
    shortDescription: 'short_description',
    fullDescription: 'full_description',
    productType: 'product_type',
    coverImageUrl: 'cover_image_url',
    price: 'price',
    currency: 'currency',
    stockQuantity: 'stock_quantity',
    digitalDeliveryUrl: 'digital_delivery_url',
    sku: 'sku',
    availability: 'availability',
    status: 'status',
    isFeatured: 'is_featured',
    salePrice: 'sale_price',
    pickupPointIds: 'pickup_point_ids',
    pickupEnabled: 'pickup_enabled',
    deliveryEnabled: 'delivery_enabled',
    variants: 'variants',
  }
  const result: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(payload)) {
    if (value === undefined) continue
    result[fieldNames[field as keyof ProductPayload]] = value
  }
  if (payload.variants !== undefined) {
    result.variants = payload.variants.map((variant, index) => ({
      name: variant.name,
      value: variant.value,
      sku: variant.sku,
      price_override: variant.priceOverride,
      stock_quantity: variant.stockQuantity,
      position: index,
      is_active: variant.isActive,
    }))
  }
  return result
}

function mapPage<Response, Item>(
  response: PageResponse<Response>,
  mapper: (item: Response) => Item,
): ProductPage<Item> {
  return {
    count: response.count,
    next: response.next,
    previous: response.previous,
    results: response.results.map(mapper),
  }
}

export const productApi = {
  async getCreatorProducts(
    filters: ProductFilters = {},
  ): Promise<ProductPage<CreatorProduct>> {
    const response = await getJson<PageResponse<ProductResponse>>(
      `/studio/products/${buildQuery({
        search: filters.search,
        status: filters.status,
        availability: filters.availability,
        product_type: filters.productType,
        featured: filters.featured,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, toCreatorProduct)
  },

  async getCreatorProduct(id: number): Promise<CreatorProduct> {
    const response = await getJson<ProductResponse>(`/studio/products/${id}/`)
    return toCreatorProduct(response)
  },

  async createProduct(payload: ProductPayload): Promise<CreatorProduct> {
    const response = await postJson<ProductResponse>(
      '/studio/products/',
      toProductPayload(payload),
    )
    return toCreatorProduct(response)
  },

  async updateProduct(
    id: number,
    payload: Partial<ProductPayload>,
  ): Promise<CreatorProduct> {
    const response = await patchJson<ProductResponse>(
      `/studio/products/${id}/`,
      toProductPayload(payload),
    )
    return toCreatorProduct(response)
  },

  async getPublicProducts(page = 1): Promise<ProductPage<PublicProduct>> {
    const response = await getJson<PageResponse<ProductResponse>>(
      `/products/${buildQuery({ page })}`,
    )
    return mapPage(response, toPublicProduct)
  },

  async getPublicProduct(slug: string): Promise<PublicProduct> {
    const response = await getJson<ProductResponse>(
      `/products/${encodeURIComponent(slug)}/`,
    )
    return toPublicProduct(response)
  },

  async initializeProductCheckout(
    payload: ProductCheckoutPayload,
  ): Promise<ProductCheckoutInitialization> {
    const body: Record<string, unknown> = { ...payload }
    const response = await postJson<{
      status: 'initialized' | 'successful'
      free?: boolean
      authorization_url?: string
      reference: string
      access_code?: string | null
      order?: {
        id: number
        product_id: number
        product_name?: string
        product_type?: ProductType
        digital_delivery_url?: string
      }
    }>('/payments/product/initialize/', body)
    return {
      status: response.status,
      free: response.free,
      authorizationUrl: response.authorization_url,
      reference: response.reference,
      accessCode: response.access_code,
      order: response.order,
    }
  },

  async verifyProductOrder(reference: string): Promise<ProductOrderVerification> {
    const response = await postJson<{
      status: ProductOrderVerification['status']
      reference: string
      order?: {
        id: number
        product_id: number
        product_slug: string
        product_name: string
        product_type: ProductType
        quantity: number
        amount: string
        currency: string
        digital_delivery_url: string
      }
    }>('/payments/product/verify/', { reference })
    return {
      status: response.status,
      reference: response.reference,
      ...(response.order && {
        order: {
          id: response.order.id,
          productId: response.order.product_id,
          productSlug: response.order.product_slug,
          productName: response.order.product_name,
          productType: response.order.product_type,
          quantity: response.order.quantity,
          amount: response.order.amount,
          currency: response.order.currency,
          digitalDeliveryUrl: response.order.digital_delivery_url,
        },
      }),
    }
  },

  async getReaderProductOrders(page = 1): Promise<ProductPage<ProductOrder>> {
    const response = await getJson<PageResponse<ProductOrderResponse>>(
      `/products/me/orders/${buildQuery({ page })}`,
    )
    return mapPage(response, toProductOrder)
  },
}
