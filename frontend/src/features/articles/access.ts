import type {
  ArticleAccessConfig,
  ArticleBlock,
  ArticleAccessType,
} from '../../types/article'

export type DemoAccessState = 'logged-out' | 'registered' | 'member' | 'purchased'

const accessLabels: Record<ArticleAccessType, string> = {
  FREE: 'Free',
  REGISTERED: 'Free',
  METERED_PREVIEW: 'Free',
  ONE_TIME_PURCHASE: 'Paid',
  MEMBERS_ONLY: 'For members',
  MEMBER_OR_PURCHASE: 'Paid',
}

export function getAccessLabel(type: ArticleAccessType): string {
  return accessLabels[type]
}

export interface ArticleBadgeInput {
  type: ArticleAccessType
  price?: string | null
  currency?: string
}

export interface ArticleBadgeContext {
  hasActivePass?: boolean
  hasUnlocked?: boolean
}

export function formatWholePrice(price: string | number | null | undefined, currency?: string): string {
  const numeric = Number(price)
  if (!Number.isFinite(numeric) || numeric <= 0) return ''
  const code = (currency || 'KES').trim().toUpperCase() || 'KES'
  return `${code} ${Math.round(numeric).toLocaleString('en-KE')}`
}

export function getArticleAccessBadge(
  access: ArticleBadgeInput,
  context: ArticleBadgeContext = {},
): string {
  if (
    access.type === 'FREE' ||
    access.type === 'REGISTERED' ||
    access.type === 'METERED_PREVIEW'
  ) {
    return 'Free'
  }
  if (context.hasUnlocked) return 'Unlocked'
  if (context.hasActivePass) return 'Included with your membership'
  const priceLabel = formatWholePrice(access.price, access.currency)
  if (priceLabel) return priceLabel
  if (access.type === 'MEMBERS_ONLY') return 'For members'
  return 'Paid'
}

export type ArticleAccessTone = 'paid' | 'free' | 'member' | 'unlocked'

export interface ArticleAccessPill {
  label: string
  tone: ArticleAccessTone
}

export function getArticleAccessPill(
  access: ArticleBadgeInput,
  context: ArticleBadgeContext = {},
): ArticleAccessPill {
  if (
    access.type === 'FREE' ||
    access.type === 'REGISTERED' ||
    access.type === 'METERED_PREVIEW'
  ) {
    return { label: 'Free', tone: 'free' }
  }
  if (context.hasUnlocked) return { label: 'Unlocked', tone: 'unlocked' }
  if (context.hasActivePass) return { label: 'Included', tone: 'member' }
  const priceLabel = formatWholePrice(access.price, access.currency)
  if (priceLabel) return { label: priceLabel, tone: 'paid' }
  if (access.type === 'MEMBERS_ONLY') return { label: 'For members', tone: 'paid' }
  return { label: 'Paid', tone: 'paid' }
}

export function getArticleAccessSummary(
  access: ArticleBadgeInput,
  context: ArticleBadgeContext & { accessDurationDays?: number | null } = {},
): string {
  const pill = getArticleAccessPill(access, context)
  if (pill.tone === 'free') return 'Free to read'
  if (pill.tone === 'unlocked') return 'Unlocked for you'
  if (pill.tone === 'member') return 'Included with your membership'
  if (access.type === 'MEMBERS_ONLY') return 'For members'
  const days = context.accessDurationDays
  const price = formatWholePrice(access.price, access.currency)
  if (price && days) return `${price} for ${days} days`
  if (price) return `${price} for lifetime access`
  return 'Paid story'
}

export function getPreviewContent(
  access: Exclude<ArticleAccessConfig, { type: 'FREE' }>,
): ArticleBlock[] {
  return access.previewContent
}

export function hasDemoEntitlement(
  access: ArticleAccessConfig,
  demoState: DemoAccessState,
): boolean {
  switch (access.type) {
    case 'FREE':
      return true
    case 'REGISTERED':
      return demoState !== 'logged-out'
    case 'METERED_PREVIEW':
      return demoState === 'member' || demoState === 'purchased'
    case 'ONE_TIME_PURCHASE':
      return demoState === 'purchased'
    case 'MEMBERS_ONLY':
      return demoState === 'member'
    case 'MEMBER_OR_PURCHASE':
      return demoState === 'member' || demoState === 'purchased'
  }
}

export function formatArticlePrice(
  priceCents: number,
  currency: 'USD',
): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(priceCents / 100)
}
