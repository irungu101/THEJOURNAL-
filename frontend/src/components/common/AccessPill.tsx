import { Check, LockKeyhole } from 'lucide-react'
import { getArticleAccessPill } from '../../features/articles/access'
import type { ArticleAccessType } from '../../types/article'
import Money from './Money'

interface AccessPillProps {
  type: ArticleAccessType
  price?: string | null
  currency?: string
  hasActivePass: boolean
  hasUnlocked: boolean
}

function AccessPill({
  type,
  price,
  currency,
  hasActivePass,
  hasUnlocked,
}: AccessPillProps) {
  const pill = getArticleAccessPill(
    { type, price, currency },
    { hasActivePass, hasUnlocked },
  )
  return (
    <span className={`article-access-badge article-access-pill is-${pill.tone}`}>
      {pill.tone === 'paid' && <LockKeyhole aria-hidden="true" size={11} />}
      {(pill.tone === 'member' || pill.tone === 'unlocked') && (
        <Check aria-hidden="true" size={12} />
      )}
      {pill.tone === 'paid' && price && Number(price) > 0 ? (
        <Money amount={price} currency={currency} showEstimate={false} />
      ) : (
        pill.label
      )}
    </span>
  )
}

export default AccessPill
