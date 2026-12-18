import { ArrowUpRight, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import ArticleParticipation from './ArticleParticipation'
import EditorialPhoto from './EditorialPhoto'
import { getAccessLabel } from '../../features/articles/access'
import { usePrefetchArticle } from '../../features/articles/articleQueries'
import { formatArticleDate } from '../../features/articles/articleUtils'
import type { ArticleCardData } from '../../types/article'

interface ArticleCardProps {
  article: ArticleCardData
  featured?: boolean
}

function ArticleCard({ article, featured = false }: ArticleCardProps) {
  const prefetchArticle = usePrefetchArticle()
  return (
    <article
      className={`article-card${featured ? ' article-card-lead' : ''}`}
      id={article.slug}
      onFocus={() => prefetchArticle(article.slug)}
      onMouseEnter={() => prefetchArticle(article.slug)}
    >
      <EditorialPhoto
        className="article-card-image"
        linkLabel={`Read ${article.title}`}
        linkTo={`/articles/${article.slug}`}
        photo={article.photo}
        sizes="(min-width: 1200px) 520px, (min-width: 800px) 45vw, 100vw"
      />
      <div className="article-card-copy">
        <div className="article-card-labels">
          <span className="category-label">{article.category}</span>
          <span className="article-access-badge">
            {getAccessLabel(article.access.type)}
          </span>
        </div>
        <h3>
          <Link to={`/articles/${article.slug}`}>{article.title}</Link>
        </h3>
        <p>{article.excerpt}</p>
        <div className="article-card-tags" aria-label="Article tags">
          {article.tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
        <div className="article-meta">
          <span>{formatArticleDate(article.publishedAt)}</span>
          <span>
            <Clock3 size={13} aria-hidden="true" />
            {article.readingTime} min read
          </span>
          <Link
            className="article-card-read-link"
            to={`/articles/${article.slug}`}
            aria-label={`Read ${article.title}`}
          >
            Read article <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <ArticleParticipation slug={article.slug} />
      </div>
    </article>
  )
}

export default ArticleCard
