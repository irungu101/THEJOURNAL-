import { Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import AccessPill from './AccessPill'
import Photo from './Photo'
import { UsdEstimate } from './Money'
import { usePrefetchArticle } from '../../features/articles/articleQueries'
import { useReaderAccess } from '../../features/articles/ReaderAccessContext'
import { formatArticleDate } from '../../features/articles/articleUtils'
import type { ArticleCardData } from '../../types/article'

interface ArticleCardProps {
  article: ArticleCardData
}

function ArticleCard({ article }: ArticleCardProps) {
  const prefetchArticle = usePrefetchArticle()
  const { hasActivePass, unlockedSlugs } = useReaderAccess()
  const hasUnlocked = unlockedSlugs.has(article.slug)

  return (
    <article
      className="article-card pe-card"
      id={article.slug}
      onFocus={() => prefetchArticle(article.slug)}
      onMouseEnter={() => prefetchArticle(article.slug)}
    >
      <div className="article-card-media">
        <Link aria-label={`Read ${article.title}`} className="pe-card-photo" to={`/articles/${article.slug}`}>
          <Photo
            alt={article.title}
            ratio="card"
            sizes="(min-width: 1200px) 380px, (min-width: 900px) 33vw, (min-width: 600px) 50vw, 100vw"
            src={article.photo.src}
            srcSet={article.photo.srcSet}
          />
        </Link>
      </div>
      <div className="article-card-copy">
        <div className="article-card-labels">
          <span className="category-label">{article.category}</span>
          <AccessPill
            currency={article.currency}
            hasActivePass={hasActivePass}
            hasUnlocked={hasUnlocked}
            price={article.price}
            type={article.access.type}
          />
        </div>
        <h3>
          <Link to={`/articles/${article.slug}`}>{article.title}</Link>
        </h3>
        <p className="article-card-excerpt">{article.excerpt}</p>
        <div className="article-card-footer">
          <div className="article-meta">
            <span>{formatArticleDate(article.publishedAt)}</span>
            <span>
              <Clock3 size={13} aria-hidden="true" />
              {article.readingTime} min read
            </span>
            <UsdEstimate amount={article.price} currency={article.currency} />
          </div>
        </div>
      </div>
    </article>
  )
}

export default ArticleCard
