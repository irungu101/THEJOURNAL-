import { ArrowRight, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePrefetchArticle } from '../../features/articles/articleQueries'
import { formatArticleDate } from '../../features/articles/articleUtils'
import ArticleParticipation from './ArticleParticipation'
import EditorialPhoto from './EditorialPhoto'
import { getAccessLabel } from '../../features/articles/access'
import type { ArticleCardData } from '../../types/article'

interface FeaturedArticleProps {
  article?: ArticleCardData | null
}

function FeaturedArticle({ article }: FeaturedArticleProps) {
  const prefetchArticle = usePrefetchArticle()
  const currentArticle = article
  if (!currentArticle) return null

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
        sizes="(min-width: 1120px) 560px, 50vw"
      />
      <div className="featured-copy">
        <div className="article-card-labels">
          <span className="category-label">{currentArticle.category}</span>
          <span className="article-access-badge">
            {getAccessLabel(currentArticle.access.type)}
          </span>
        </div>
        <h3>{currentArticle.title}</h3>
        <p>{currentArticle.excerpt}</p>
        <div className="article-meta">
          <span>{formatArticleDate(currentArticle.publishedAt)}</span>
          <span>
            <Clock3 size={13} aria-hidden="true" />
            {currentArticle.readingTime} min read
          </span>
        </div>
        <Link
          className="text-link"
          to={`/articles/${currentArticle.slug}`}
        >
          Read the story <ArrowRight size={15} aria-hidden="true" />
        </Link>
        <ArticleParticipation slug={currentArticle.slug} />
      </div>
    </article>
  )
}

export default FeaturedArticle
