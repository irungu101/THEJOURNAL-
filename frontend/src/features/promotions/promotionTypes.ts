export type PromotionStatus = 'DRAFT' | 'PUBLISHED' | 'INACTIVE' | 'ARCHIVED'

export type PromotionType =
  | 'BOOK'
  | 'MERCHANDISE'
  | 'COURSE'
  | 'EVENT'
  | 'SERVICE'
  | 'PROJECT'
  | 'OTHER'

export type PromotionPlacement = 'HOME_FEATURED' | 'HOME_CARDS' | 'OFFERS'

export interface CreatorPromotion {
  id: number
  title: string
  slug: string
  description: string
  promotionType: PromotionType
  imageUrl: string
  destinationUrl: string
  destinationPath: string
  price: string | null
  currency: string
  status: PromotionStatus
  startAt: string | null
  endAt: string | null
  isFeatured: boolean
  showOnHomepage: boolean
  showOnOffers: boolean
  viewCount: number
  clickCount: number
  isExternalDestination: boolean
  clickUrl: string
  createdAt: string
  updatedAt: string
}

export interface PublicPromotion {
  id: number
  title: string
  slug: string
  description: string
  promotionType: PromotionType
  imageUrl: string
  price: string | null
  currency: string
  startAt: string | null
  endAt: string | null
  isFeatured: boolean
  isExternalDestination: boolean
  clickUrl: string
}

export interface PromotionPayload {
  title: string
  slug: string
  description: string
  promotionType: PromotionType
  imageUrl: string
  destinationUrl: string
  destinationPath: string
  price: string | null
  currency: string
  status: PromotionStatus
  startAt: string | null
  endAt: string | null
  isFeatured: boolean
  showOnHomepage: boolean
  showOnOffers: boolean
}

export interface PromotionFilters {
  search?: string
  status?: PromotionStatus | ''
  promotionType?: PromotionType | ''
  page?: number
  pageSize?: number
}

export interface PromotionPage<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}
