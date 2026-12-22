import { ArrowRight, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePrefetchArticle } from '../../features/articles/articleQueries'
import { useReaderAccess } from '../../features/articles/ReaderAccessContext'
import { formatArticleDate } from '../../features/articles/articleUtils'
import EditorialPhoto from './EditorialPhoto'
import { getArticleAccessBadge } from '../../features/articles/access'
import type { ArticleCardData } from '../../types/article'

interface FeaturedArticleProps {
  article?: ArticleCardData | null
}

function FeaturedArticle({ article }: FeaturedArticleProps) {
  const prefetchArticle = usePrefetchArticle()
  const { hasActivePass, unlockedSlugs } = useReaderAccess()
  const currentArticle = article
  if (!currentArticle) return null

  const badge = getArticleAccessBadge(
    {
      type: currentArticle.access.type,
      price: currentArticle.price,
      currency: currentArticle.currency,
    },
    {
      hasActivePass,
      hasUnlocked: unlockedSlugs.has(currentArticle.slug),
    },
  )

  return (
    <article
      className="featured-article"
      onFocus={() => prefetchArticle(currentArticle.slug)}
      onMouseEnter={() => prefetchArticle(currentArticle.slug)}
    >
      <EditorialPhoto
        className="featured-image"
        linkLabel={`Read ${currentArticle.title}`}
        linkTo={`/articles/${currentArticle.slug}`}
        photo={currentArticle.photo}
        sizes="(min-width: 1200px) 560px, (min-width: 800px) 50vw, 100vw"
      />
      <div className="featured-copy">
        <div className="article-card-labels">
          <span className="category-label">{currentArticle.category}</span>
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
          </div>
          <span className="article-access-badge">{badge}</span>
        </div>
        <Link className="text-link featured-read-link" to={`/articles/${currentArticle.slug}`}>
          Read the story <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  )
}

export default FeaturedArticle
