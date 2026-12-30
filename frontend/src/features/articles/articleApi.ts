import { getJson, patchJson, postJson, deleteJson, ApiError } from '../auth/apiClient'
import type {
  ArticleCreatePayload,
  ArticleComment,
  ArticleCommentPayload,
  CommunityDiscussionListResponse,
  ArticleDetailEntry,
  ArticleListResponse,
  ArticlePurchasePaymentInitialization,
  ArticlePurchasePaymentVerification,
  ArticleSearchFilters,
  ArticleUpdatePayload,
  CategoryListEntry,
  CreatorArticleListEntry,
  CreatorArticleFilters,
  CreatorArticleListResponse,
  TagListEntry,
} from './articleTypes'

const ARTICLE_DETAIL_REQUEST_TIMEOUT_MS = 15_000

interface CreatorArticleListEntryResponse {
  id: number
  slug: string
  title: string
  subtitle: string
  category: CreatorArticleListEntry['category']
  tags: CreatorArticleListEntry['tags']
  status: CreatorArticleListEntry['status']
  access_type: CreatorArticleListEntry['accessType']
  price?: string | null
  currency?: string
  published_at: string | null
  scheduled_at: string | null
  updated_at: string
  is_featured: boolean
  reading_time_minutes: number
  views?: number
}

interface CreatorArticleListResponseData {
  count: number
  next: string | null
  previous: string | null
  results: CreatorArticleListEntryResponse[]
}

type ArticlePurchasePaymentInitializationResponse =
  | {
      status: 'initialized'
      authorization_url: string
      reference: string
      access_code: string | null
    }
  | {
      status: 'pending'
      reference: string
    }

interface ArticlePurchasePaymentVerificationResponse {
  status: ArticlePurchasePaymentVerification['status']
  reference: string
  purchase?: {
    id: number
    article_id: number
    article_slug: string
    article_title: string
  }
}

const articleRequestFieldNames: Record<string, string> = {
  title: 'title',
  slug: 'slug',
  subtitle: 'subtitle',
  content: 'content',
  featuredImageUrl: 'featured_image_url',
  imageCaption: 'image_caption',
  imageAttribution: 'image_attribution',
  category: 'category',
  tags: 'tags',
  status: 'status',
  accessType: 'access_type',
  price: 'price',
  currency: 'currency',
  accessDurationDays: 'access_duration_days',
  seoTitle: 'seo_title',
  seoDescription: 'seo_description',
  seoImageUrl: 'seo_image_url',
  scheduledAt: 'scheduled_at',
  isFeatured: 'is_featured',
  previewBoundary: 'preview_boundary',
  requiredMembershipPlan: 'required_membership_plan',
}

function toArticleRequestPayload(
  payload: ArticleCreatePayload | ArticleUpdatePayload,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(payload)) {
    if (value === undefined) continue
    const apiField = articleRequestFieldNames[field]
    if (!apiField) throw new Error(`Unsupported article field: ${field}`)
    result[apiField] = value
  }
  return result
}

function toCreatorArticle(
  entry: CreatorArticleListEntryResponse,
): CreatorArticleListEntry {
  return {
    id: entry.id,
    slug: entry.slug,
    title: entry.title,
    subtitle: entry.subtitle,
    category: entry.category,
    tags: entry.tags,
    status: entry.status,
    accessType: entry.access_type,
    price: entry.price,
    currency: entry.currency,
    publishedAt: entry.published_at,
    scheduledAt: entry.scheduled_at,
    updatedAt: entry.updated_at,
    isFeatured: entry.is_featured,
    readingTimeMinutes: entry.reading_time_minutes,
    views: entry.views ?? 0,
  }
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    searchParams.set(key, String(value))
  }
  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

export const articleApi = {
  async getArticles(
    filters: ArticleSearchFilters = {},
  ): Promise<ArticleListResponse> {
    const query = buildQuery({
      search: filters.search,
      category: filters.category,
      access: filters.access,
      tag: filters.tag,
      featured: filters.featured,
      ordering: filters.ordering,
      page: filters.page,
      page_size: filters.pageSize,
    })
    return getJson(`/articles/${query}`)
  },

  async getArticleBySlug(
    slug: string,
    querySignal?: AbortSignal,
  ): Promise<ArticleDetailEntry> {
    const controller = new AbortController()
    let timedOut = false
    const timeoutId = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, ARTICLE_DETAIL_REQUEST_TIMEOUT_MS)
    const abortForQuery = () => controller.abort()

    if (querySignal?.aborted) {
      controller.abort()
    } else {
      querySignal?.addEventListener('abort', abortForQuery, { once: true })
    }

    try {
      return await getJson(
        `/articles/${encodeURIComponent(slug)}/`,
        { signal: controller.signal },
      )
    } catch (error) {
      if (timedOut) {
        throw new ApiError(
          'The article request timed out. Please try again.',
          408,
        )
      }
      throw error
    } finally {
      clearTimeout(timeoutId)
      querySignal?.removeEventListener('abort', abortForQuery)
    }
  },

  async getArticleComments(slug: string): Promise<ArticleComment[]> {
    return getJson(`/articles/${encodeURIComponent(slug)}/comments/`)
  },

  async getCommunityDiscussions(
    filters: { page?: number; pageSize?: number } = {},
  ): Promise<CommunityDiscussionListResponse> {
    const query = buildQuery({
      page: filters.page,
      page_size: filters.pageSize,
    })
    return getJson(`/community/discussions/${query}`)
  },

  async initializeArticlePurchase(
    articleId: number,
  ): Promise<ArticlePurchasePaymentInitialization> {
    const response = await postJson<ArticlePurchasePaymentInitializationResponse>(
      '/payments/article/initialize/',
      { article_id: articleId },
    )
    if (response.status === 'pending') {
      return {
        status: 'pending',
        reference: response.reference,
      }
    }
    return {
      status: 'initialized',
      authorizationUrl: response.authorization_url,
      reference: response.reference,
      accessCode: response.access_code,
    }
  },

  async verifyArticlePurchasePayment(
    reference: string,
  ): Promise<ArticlePurchasePaymentVerification> {
    const response = await postJson<ArticlePurchasePaymentVerificationResponse>(
      '/payments/article/verify/',
      { reference },
    )
    return {
      status: response.status,
      reference: response.reference,
      ...(response.purchase && {
        purchase: {
          id: response.purchase.id,
          articleId: response.purchase.article_id,
          articleSlug: response.purchase.article_slug,
          articleTitle: response.purchase.article_title,
        },
      }),
    }
  },

  async createArticleComment(
    slug: string,
    payload: ArticleCommentPayload,
  ): Promise<ArticleComment> {
    return postJson(
      `/articles/${encodeURIComponent(slug)}/comments/`,
      {
        content: payload.content,
        ...(payload.parentId === undefined
          ? {}
          : { parent_id: payload.parentId }),
      },
    )
  },

  async getCategories(): Promise<CategoryListEntry[]> {
    return getJson('/categories/')
  },

  async getCategoryBySlug(slug: string): Promise<CategoryListEntry> {
    return getJson(`/categories/${slug}/`)
  },

  async getTags(): Promise<TagListEntry[]> {
    return getJson('/tags/')
  },

  async getCreatorArticles(
    filters: CreatorArticleFilters = {},
  ): Promise<CreatorArticleListResponse> {
    const query = buildQuery({
      search: filters.search,
      status: filters.status,
      category: filters.category,
      ordering: filters.ordering,
      page: filters.page,
      page_size: filters.pageSize,
    })
    const response = await getJson<CreatorArticleListResponseData>(
      `/creator/articles/${query}`,
    )
    return {
      ...response,
      results: response.results.map(toCreatorArticle),
    }
  },

  async getCreatorArticle(id: number): Promise<ArticleDetailEntry> {
    return getJson(`/creator/articles/${id}/`)
  },

  async createArticle(
    payload: ArticleCreatePayload,
  ): Promise<ArticleDetailEntry> {
    return postJson(
      '/creator/articles/',
      toArticleRequestPayload(payload),
    )
  },

  async updateArticle(
    id: number,
    payload: ArticleUpdatePayload,
  ): Promise<ArticleDetailEntry> {
    return patchJson(
      `/creator/articles/${id}/`,
      toArticleRequestPayload(payload),
    )
  },

  async deleteArticle(id: number): Promise<void> {
    await deleteJson(`/creator/articles/${id}/`)
  },
}

export { ApiError }