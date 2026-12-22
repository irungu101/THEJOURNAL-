import { Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import EditorialPhoto from './EditorialPhoto'
import { getArticleAccessBadge } from '../../features/articles/access'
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
  const badge = getArticleAccessBadge(
    {
      type: article.access.type,
      price: article.price,
      currency: article.currency,
    },
    {
      hasActivePass,
      hasUnlocked: unlockedSlugs.has(article.slug),
    },
  )

  return (
    <article
      className="article-card"
      id={article.slug}
      onFocus={() => prefetchArticle(article.slug)}
      onMouseEnter={() => prefetchArticle(article.slug)}
    >
      <EditorialPhoto
        className="article-card-image"
        linkLabel={`Read ${article.title}`}
        linkTo={`/articles/${article.slug}`}
        photo={article.photo}
        sizes="(min-width: 1200px) 380px, (min-width: 900px) 33vw, (min-width: 600px) 50vw, 100vw"
      />
      <div className="article-card-copy">
        <div className="article-card-labels">
          <span className="category-label">{article.category}</span>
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
          </div>
          <span className="article-access-badge">{badge}</span>
        </div>
      </div>
    </article>
  )
}

export default ArticleCard
