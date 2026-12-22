export type ArticleAccessType =
  | 'FREE'
  | 'REGISTERED'
  | 'METERED_PREVIEW'
  | 'ONE_TIME_PURCHASE'
  | 'MEMBERS_ONLY'
  | 'MEMBER_OR_PURCHASE'

export const ARTICLE_CATEGORIES = [
  'Politics & Governance',
  'Culture & Society',
  'Social Commentary',
  'Opinion & Criticism',
  'Feminism & Womanhood',
  'Ideas & Reflections',
] as const

export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number]

export type ArticleBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'quote'; text: string; attribution?: string }
  | { type: 'list'; items: string[]; ordered?: boolean }
  | { type: 'image'; photo: EditorialPhoto; caption: string }

export interface PhotoAsset {
  src: string
  srcSet: string
  alt: string
  width: number
  height: number
  photographer: string
  photographerUrl: string
  sourceUrl: string
  objectPosition?: string
}

export interface EditorialPhoto extends PhotoAsset {
  fallback: PhotoAsset
}

interface PreviewConfig {
  previewContent: ArticleBlock[]
}

export type ArticleAccessConfig =
  | { type: 'FREE' }
  | ({ type: 'REGISTERED' } & PreviewConfig)
  | ({ type: 'METERED_PREVIEW'; previewBoundary: string } & PreviewConfig)
  | ({
      type: 'ONE_TIME_PURCHASE'
      priceCents: number
      currency: 'USD'
    } & PreviewConfig)
  | ({
      type: 'MEMBERS_ONLY'
      membershipRequirement: string
    } & PreviewConfig)
  | ({
      type: 'MEMBER_OR_PURCHASE'
      priceCents: number
      currency: 'USD'
      membershipRequirement: string
    } & PreviewConfig)

interface ArticlePresentation {
  id: string
  slug: string
  title: string
  excerpt: string
  photo: EditorialPhoto
  category: ArticleCategory
  tags: string[]
  author: string
  publishedAt: string
  updatedAt?: string
  readingTime: number
  featured: boolean
  status: 'draft' | 'published'
  isSample: true
}

export interface ArticleCardData {
  id: string | number
  slug: string
  title: string
  excerpt: string
  photo: EditorialPhoto
  category: string
  tags: string[]
  author: string
  publishedAt: string
  updatedAt?: string
  readingTime: number
  featured?: boolean
  access: {
    type: ArticleAccessType
  }
  price?: string | null
  currency?: string
}

export type Article =
  | (ArticlePresentation & {
      access: Extract<ArticleAccessConfig, { type: 'FREE' }>
      content: ArticleBlock[]
    })
  | (ArticlePresentation & {
      access: Exclude<ArticleAccessConfig, { type: 'FREE' }>
      content?: never
    })
