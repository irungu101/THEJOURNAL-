export type ArticlePublicationStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'PUBLISHED'
  | 'ARCHIVED'

export type ArticleAccessType =
  | 'FREE'
  | 'REGISTERED'
  | 'METERED_PREVIEW'
  | 'ONE_TIME_PURCHASE'
  | 'MEMBERS_ONLY'
  | 'MEMBER_OR_PURCHASE'

export interface ArticleAuthor {
  id: number
  email: string
  displayName?: string
  display_name?: string
  role: 'READER' | 'CREATOR' | 'ADMIN'
  createdAt?: string
  created_at?: string
}

export interface ArticleCategory {
  id: number
  name: string
  slug: string
  description: string
  displayOrder?: number
  display_order?: number
  isActive?: boolean
  is_active?: boolean
  articleCount?: number
  article_count?: number
}

export interface ArticleTag {
  id: number
  name: string
  slug: string
}

export interface ArticleImagePhoto {
  src: string
  srcSet: string
  alt: string
  width: number
  height: number
  photographer: string
  photographerUrl: string
  sourceUrl: string
  objectPosition?: string
  fallback?: ArticleImagePhoto
}

export interface ArticleImageBlock {
  type: 'image'
  photo: ArticleImagePhoto
  caption: string
  id?: string
}

export type ArticleBlock =
  | { type: 'paragraph'; text: string; id?: string }
  | { type: 'heading'; text: string; id?: string }
  | { type: 'quote'; text: string; attribution?: string; id?: string }
  | { type: 'list'; items: string[]; ordered?: boolean; id?: string }
  | ArticleImageBlock

export interface ArticleListResponse {
  count: number
  next: string | null
  previous: string | null
  results: ArticleListEntry[]
}

export interface ArticleListEntry {
  id: number
  slug: string
  title: string
  subtitle: string
  preview_text?: string
  featuredImageUrl?: string
  featured_image_url?: string
  imageCaption?: string
  image_caption?: string
  author: ArticleAuthor
  category: ArticleCategory
  tags: ArticleTag[]
  status: ArticlePublicationStatus
  accessType?: ArticleAccessType
  access_type?: ArticleAccessType
  price?: string | null
  currency?: string
  publishedAt?: string | null
  published_at?: string | null
  updatedAt?: string
  updated_at?: string
  isFeatured?: boolean
  is_featured?: boolean
  readingTimeMinutes?: number
  reading_time_minutes?: number
  views?: number
}

export interface ArticleDetailEntry {
  id: number
  slug: string
  title: string
  subtitle: string
  content: ArticleBlock[]
  has_full_content_access: boolean
  featured_image_url: string
  image_caption: string
  image_attribution: string
  author: ArticleAuthor
  category: ArticleCategory
  tags: ArticleTag[]
  status: ArticlePublicationStatus
  access_type: ArticleAccessType
  access_duration_days?: number | null
  price?: string | null
  currency?: string
  seo_title: string
  seo_description: string
  seo_image_url?: string
  published_at: string | null
  scheduled_at?: string | null
  preview_boundary?: string
  required_membership_plan?: string | null
  updated_at: string
  is_featured: boolean
  reading_time_minutes: number
  toc?: Array<{ id: string; text: string }>
  prev_article?: { slug: string; title: string } | null
  next_article?: { slug: string; title: string } | null
  related?: Array<{ slug: string; title: string }>
  buyers_count?: number
  total_earnings?: string
}

export interface ArticleComment {
  id: number
  parent_id: number | null
  author_name: string
  content: string
  created_at: string
  updated_at: string
}

export interface ArticleCommentPayload {
  content: string
  parentId?: number
}

export interface CommunityDiscussion {
  id: number
  author_name: string
  content: string
  created_at: string
  reply_count: number
  article: {
    slug: string
    title: string
    category: {
      name: string
      slug: string
    }
  }
}

export interface CommunityDiscussionListResponse {
  count: number
  next: string | null
  previous: string | null
  results: CommunityDiscussion[]
}

export type ArticlePurchasePaymentInitialization =
  | {
      status: 'initialized'
      authorizationUrl: string
      reference: string
      accessCode: string | null
    }
  | {
      status: 'pending'
      reference: string
    }

export interface ArticlePurchasePaymentVerification {
  status: 'successful' | 'pending'
  reference: string
  purchase?: {
    id: number
    articleId: number
    articleSlug: string
    articleTitle: string
  }
}

interface ArticleWritePayload {
  title?: string
  slug?: string
  subtitle?: string
  content?: ArticleBlock[]
  featuredImageUrl?: string
  imageCaption?: string
  imageAttribution?: string
  category?: string
  tags?: string[]
  status?: ArticlePublicationStatus
  accessType?: ArticleAccessType
  price?: string | null
  currency?: string
  accessDurationDays?: number | null
  seoTitle?: string
  seoDescription?: string
  seoImageUrl?: string
  scheduledAt?: string | null
  isFeatured?: boolean
  previewBoundary?: string
  requiredMembershipPlan?: string | null
}

export interface ArticleCreatePayload extends ArticleWritePayload {
  title: string
  category: string
}

export interface ArticleUpdatePayload extends ArticleWritePayload {
}

export interface ArticleSearchFilters {
  access?: string
  featured?: boolean
  search?: string
  category?: string
  tag?: string
  ordering?: string
  page?: number
  pageSize?: number
}

export interface CreatorArticleFilters {
  search?: string
  status?: ArticlePublicationStatus
  category?: string
  ordering?: string
  page?: number
  pageSize?: number
}

export interface CreatorArticleListEntry {
  id: number
  slug: string
  title: string
  subtitle: string
  category: ArticleCategory
  tags: ArticleTag[]
  status: ArticlePublicationStatus
  accessType: ArticleAccessType
  price?: string | null
  currency?: string
  publishedAt: string | null
  scheduledAt: string | null
  updatedAt: string
  isFeatured: boolean
  readingTimeMinutes: number
  views: number
}

export interface CreatorArticleListResponse {
  count: number
  next: string | null
  previous: string | null
  results: CreatorArticleListEntry[]
}

export interface ApiErrorPayload {
  detail?: string
  non_field_errors?: string[]
  [key: string]: unknown
}

export interface CategoryListEntry {
  id: number
  name: string
  slug: string
  description: string
  displayOrder?: number
  display_order?: number
  isActive?: boolean
  is_active?: boolean
  articleCount?: number
  article_count?: number
}

export interface TagListEntry {
  id: number
  name: string
  slug: string
}