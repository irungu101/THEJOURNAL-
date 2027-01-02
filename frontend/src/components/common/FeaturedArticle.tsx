import { ArrowRight, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePrefetchArticle } from '../../features/articles/articleQueries'
import { useReaderAccess } from '../../features/articles/ReaderAccessContext'
import { formatArticleDate } from '../../features/articles/articleUtils'
import AccessPill from './AccessPill'
import Photo from './Photo'
import { UsdEstimate } from './Money'
import type { ArticleCardData } from '../../types/article'

interface FeaturedArticleProps {
  article?: ArticleCardData | null
}

function FeaturedArticle({ article }: FeaturedArticleProps) {
  const prefetchArticle = usePrefetchArticle()
  const { hasActivePass, unlockedSlugs } = useReaderAccess()
  const currentArticle = article
  if (!currentArticle) return null

  return (
    <article
      className="featured-article"
      onFocus={() => prefetchArticle(currentArticle.slug)}
      onMouseEnter={() => prefetchArticle(currentArticle.slug)}
    >
      <div className="article-card-media">
        <Link aria-label={`Read ${currentArticle.title}`} to={`/articles/${currentArticle.slug}`}>
          <Photo
            alt={currentArticle.title}
            ratio="cover"
            sizes="(min-width: 1200px) 560px, (min-width: 800px) 50vw, 100vw"
            src={currentArticle.photo.src}
            srcSet={currentArticle.photo.srcSet}
          />
        </Link>
      </div>
      <div className="featured-copy">
        <div className="article-card-labels">
          <span className="category-label">{currentArticle.category}</span>
          <AccessPill
            currency={currentArticle.currency}
            hasActivePass={hasActivePass}
            hasUnlocked={unlockedSlugs.has(currentArticle.slug)}
            price={currentArticle.price}
            type={currentArticle.access.type}
          />
        </div>
        <h3>
          <Link to={`/articles/${currentArticle.slug}`}>{currentArticle.title}</Link>
        </h3>
        <p className="featured-excerpt">{currentArticle.excerpt}</p>
        <div className="article-card-footer">
          <div className="article-meta">
            <span>{formatArticleDate(currentArticle.publishedAt)}</span>
            <span>
              <Clock3 size={13} aria-hidden="true" />
              {currentArticle.readingTime} min read
            </span>
            <UsdEstimate amount={currentArticle.price} currency={currentArticle.currency} />
          </div>
        </div>
        <Link className="text-link featured-read-link" to={`/articles/${currentArticle.slug}`}>
          Read the story <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  )
}

export default FeaturedArticle
