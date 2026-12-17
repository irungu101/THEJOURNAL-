import type {
  ArticleAccessConfig,
  ArticleBlock,
  ArticleAccessType,
} from '../../types/article'

export type DemoAccessState = 'logged-out' | 'registered' | 'member' | 'purchased'

const accessLabels: Record<ArticleAccessType, string> = {
  FREE: 'Free',
  REGISTERED: 'Reader account',
  METERED_PREVIEW: 'Metered preview',
  ONE_TIME_PURCHASE: 'Individual access',
  MEMBERS_ONLY: 'Members only',
  MEMBER_OR_PURCHASE: 'Member or purchase',
}

export function getAccessLabel(type: ArticleAccessType): string {
  return accessLabels[type]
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
