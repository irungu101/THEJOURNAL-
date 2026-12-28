export type ProductType = 'PHYSICAL' | 'DIGITAL' | 'SERVICE'
export type ProductAvailability = 'AVAILABLE' | 'UNAVAILABLE'
export type ProductStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'

export interface ProductVariantPayload {
  name: string
  value: string
  sku: string
  priceOverride: string | null
  stockQuantity: number | null
  isActive: boolean
}

export interface CreatorProduct {
  id: number
  name: string
  slug: string
  shortDescription: string
  fullDescription: string
  productType: ProductType
  coverImageUrl: string
  price: string
  currency: string
  stockQuantity?: number | null
  digitalDeliveryUrl?: string
  sku: string
  availability: ProductAvailability
  status: ProductStatus
  isFeatured: boolean
  salePrice?: string | null
  pickupPointIds?: number[]
  pickupEnabled?: boolean
  deliveryEnabled?: boolean
  variants?: ProductVariantPayload[]
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ProductPayload {
  name: string
  slug: string
  shortDescription: string
  fullDescription: string
  productType: ProductType
  coverImageUrl: string
  price: string
  currency: string
  stockQuantity?: number | null
  digitalDeliveryUrl?: string
  sku: string
  availability: ProductAvailability
  status: ProductStatus
  isFeatured: boolean
  salePrice?: string | null
  pickupPointIds?: number[]
  pickupEnabled?: boolean
  deliveryEnabled?: boolean
  variants?: ProductVariantPayload[]
}

export interface ProductFilters {
  search?: string
  status?: ProductStatus | ''
  availability?: ProductAvailability | ''
  productType?: ProductType | ''
  featured?: 'true' | 'false' | ''
  page?: number
  pageSize?: number
}

export interface ProductPage<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface PublicProductVariant {
  id: number
  name: string
  value: string
  sku: string
  priceOverride: string | null
  stockQuantity: number | null
  isActive: boolean
}

export interface PublicProduct {
  id: number
  name: string
  slug: string
  shortDescription: string
  fullDescription: string
  productType: ProductType
  coverImageUrl: string
  price: string
  currency: string
  stockQuantity?: number | null
  sku: string
  availability: ProductAvailability
  isFeatured: boolean
  publishedAt: string | null
  categoryName?: string
  categorySlug?: string
  salePrice?: string | null
  compareAtPrice?: string | null
  effectivePrice?: string
  isOnSale?: boolean
  pickupEnabled?: boolean
  deliveryEnabled?: boolean
  variants?: PublicProductVariant[]
  images?: Array<{ id: number; imageUrl: string; altText: string }>
}

export interface ProductCheckoutPayload {
  product_id: number
  quantity: number
  recipient_name?: string
  phone?: string
  address_line_1?: string
  address_line_2?: string
  city?: string
  region?: string
  postal_code?: string
  country?: string
}

export interface ProductCheckoutInitialization {
  status: 'initialized' | 'successful'
  free?: boolean
  authorizationUrl?: string
  reference: string
  accessCode?: string | null
  order?: {
    id: number
    product_id: number
    product_name?: string
    product_type?: ProductType
    digital_delivery_url?: string
  }
}

export interface ProductOrder {
  id: number
  productId: number
  productSlug: string
  productName: string
  productType: ProductType
  quantity: number
  unitPrice: string
  amount: string
  currency: string
  status: 'PENDING' | 'SUCCESSFUL' | 'FAILED' | 'REFUNDED' | 'CANCELLED'
  transactionReference: string
  digitalDeliveryUrl: string
  fulfilmentStatus: string
  recipientName: string
  phone: string
  addressLine1: string
  addressLine2: string
  city: string
  region: string
  postalCode: string
  country: string
  paymentFees: string
  purchasedAt: string | null
  createdAt: string
}

export interface ProductOrderVerification {
  status: 'successful' | 'pending' | 'failed'
  reference: string
  order?: {
    id: number
    productId: number
    productSlug: string
    productName: string
    productType: ProductType
    quantity: number
    amount: string
    currency: string
    digitalDeliveryUrl: string
  }
}
