import { getJson, patchJson, postJson } from '../auth/apiClient'
import type {
  CreatorPromotion,
  PromotionFilters,
  PromotionPage,
  PromotionPayload,
  PublicPromotion,
  PromotionPlacement,
  PromotionStatus,
  PromotionType,
} from './promotionTypes'

interface PromotionResponse {
  id: number
  title: string
  slug: string
  description: string
  promotion_type: PromotionType
  image_url: string
  destination_url?: string
  destination_path?: string
  price: string | null
  currency: string
  status?: PromotionStatus
  start_at: string | null
  end_at: string | null
  is_featured: boolean
  show_on_homepage?: boolean
  show_on_offers?: boolean
  view_count?: number
  click_count?: number
  is_external_destination: boolean
  click_url: string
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

function toCreatorPromotion(response: PromotionResponse): CreatorPromotion {
  return {
    id: response.id,
    title: response.title,
    slug: response.slug,
    description: response.description,
    promotionType: response.promotion_type,
    imageUrl: response.image_url,
    destinationUrl: response.destination_url ?? '',
    destinationPath: response.destination_path ?? '',
    price: response.price,
    currency: response.currency,
    status: response.status ?? 'DRAFT',
    startAt: response.start_at,
    endAt: response.end_at,
    isFeatured: response.is_featured,
    showOnHomepage: response.show_on_homepage ?? false,
    showOnOffers: response.show_on_offers ?? false,
    viewCount: response.view_count ?? 0,
    clickCount: response.click_count ?? 0,
    isExternalDestination: response.is_external_destination,
    clickUrl: response.click_url,
    createdAt: response.created_at ?? '',
    updatedAt: response.updated_at ?? '',
  }
}

function toPublicPromotion(response: PromotionResponse): PublicPromotion {
  return {
    id: response.id,
    title: response.title,
    slug: response.slug,
    description: response.description,
    promotionType: response.promotion_type,
    imageUrl: response.image_url,
    price: response.price,
    currency: response.currency,
    startAt: response.start_at,
    endAt: response.end_at,
    isFeatured: response.is_featured,
    isExternalDestination: response.is_external_destination,
    clickUrl: response.click_url,
  }
}

function toRequestPayload(payload: Partial<PromotionPayload>) {
  const fieldNames: Record<keyof PromotionPayload, string> = {
    title: 'title',
    slug: 'slug',
    description: 'description',
    promotionType: 'promotion_type',
    imageUrl: 'image_url',
    destinationUrl: 'destination_url',
    destinationPath: 'destination_path',
    price: 'price',
    currency: 'currency',
    status: 'status',
    startAt: 'start_at',
    endAt: 'end_at',
    isFeatured: 'is_featured',
    showOnHomepage: 'show_on_homepage',
    showOnOffers: 'show_on_offers',
  }
  const result: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(payload)) {
    if (value === undefined) continue
    result[fieldNames[field as keyof PromotionPayload]] = value
  }
  return result
}

function mapPage<Response, Item>(
  response: PageResponse<Response>,
  mapper: (item: Response) => Item,
): PromotionPage<Item> {
  return {
    count: response.count,
    next: response.next,
    previous: response.previous,
    results: response.results.map(mapper),
  }
}

export const promotionApi = {
  async getCreatorPromotions(
    filters: PromotionFilters = {},
  ): Promise<PromotionPage<CreatorPromotion>> {
    const response = await getJson<PageResponse<PromotionResponse>>(
      `/promotions/creator/${buildQuery({
        search: filters.search,
        status: filters.status,
        promotion_type: filters.promotionType,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, toCreatorPromotion)
  },

  async createPromotion(payload: PromotionPayload): Promise<CreatorPromotion> {
    const response = await postJson<PromotionResponse>(
      '/promotions/creator/',
      toRequestPayload(payload),
    )
    return toCreatorPromotion(response)
  },

  async updatePromotion(
    id: number,
    payload: Partial<PromotionPayload>,
  ): Promise<CreatorPromotion> {
    const response = await patchJson<PromotionResponse>(
      `/promotions/creator/${id}/`,
      toRequestPayload(payload),
    )
    return toCreatorPromotion(response)
  },

  async getPublicPromotions(
    placement: PromotionPlacement,
    page = 1,
  ): Promise<PromotionPage<PublicPromotion>> {
    const response = await getJson<PageResponse<PromotionResponse>>(
      `/promotions/${buildQuery({ placement, page })}`,
    )
    return mapPage(response, toPublicPromotion)
  },
}
