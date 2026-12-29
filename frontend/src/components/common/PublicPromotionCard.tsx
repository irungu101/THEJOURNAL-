import { ArrowUpRight, Image } from 'lucide-react'
import type { PublicPromotion } from '../../features/promotions/promotionTypes'
import Money from './Money'
import './PublicPromotionCard.css'

const typeLabels: Record<PublicPromotion['promotionType'], string> = {
  BOOK: 'Books and e-books',
  MERCHANDISE: 'Merchandise',
  COURSE: 'Courses and workshops',
  EVENT: 'Events and appearances',
  SERVICE: 'Services and consulting',
  PROJECT: 'Projects and collaborations',
  OTHER: 'From the creator',
}

function PublicPromotionCard({
  promotion,
  featured = false,
}: {
  promotion: PublicPromotion
  featured?: boolean
}) {
  return (
    <article className={`public-promotion-card${featured ? ' is-featured' : ''}`}>
      {promotion.imageUrl ? (
        <img
          alt=""
          className="public-promotion-image"
          loading="lazy"
          src={promotion.imageUrl}
        />
      ) : (
        <div aria-hidden="true" className="public-promotion-image public-promotion-image-empty">
          <Image size={24} strokeWidth={1.5} />
        </div>
      )}
      <div className="public-promotion-copy">
        <span className="eyebrow">{typeLabels[promotion.promotionType]}</span>
        <h2>{promotion.title}</h2>
        {promotion.description && <p>{promotion.description}</p>}
        <div className="public-promotion-footer">
          {promotion.price !== null && (
            <span className="public-promotion-price">
              <Money amount={promotion.price} currency={promotion.currency} />
            </span>
          )}
          <a
            className="public-promotion-link"
            href={promotion.clickUrl}
            rel={promotion.isExternalDestination ? 'noopener noreferrer' : undefined}
            target={promotion.isExternalDestination ? '_blank' : undefined}
          >
            View offering
            <ArrowUpRight aria-hidden="true" size={15} />
            {promotion.isExternalDestination && (
              <span className="sr-only"> (opens in a new tab)</span>
            )}
          </a>
        </div>
      </div>
    </article>
  )
}

export default PublicPromotionCard
