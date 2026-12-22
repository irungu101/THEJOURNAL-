import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ArticleCard from '../../../components/common/ArticleCard'
import type { ArticleCardData } from '../../../types/article'

interface ArticleNavigationProps {
  article: ArticleCardData
  articles: ArticleCardData[]
  complete?: boolean
}

function ArticleNavigation({
  article,
  articles,
  complete = false,
}: ArticleNavigationProps) {
  const index = complete
    ? articles.findIndex((item) => item.slug === article.slug)
    : -1
  const positionKnown = index >= 0
  const previous = positionKnown && index > 0
    ? articles[index - 1]
    : undefined
  const next = positionKnown && index < articles.length - 1
    ? articles[index + 1]
    : undefined
  const related = articles
    .filter(
      (item) =>
        item.slug !== article.slug &&
        (item.category === article.category ||
          item.tags.some((tag) => article.tags.includes(tag))),
    )
    .slice(0, 3)

  return (
    <nav aria-label="Article navigation" className="article-navigation">
      <div className="article-neighbor-links">
        {previous ? (
          <Link className="article-neighbor article-neighbor-previous" to={`/articles/${previous.slug}`}>
            <span>
              <ArrowLeft size={14} aria-hidden="true" /> Previous article
            </span>
            <strong>{previous.title}</strong>
          </Link>
        ) : (
          <span className="article-neighbor-placeholder" aria-hidden="true" />
        )}
        {next ? (
          <Link className="article-neighbor article-neighbor-next" to={`/articles/${next.slug}`}>
            <span>
              Next article <ArrowRight size={14} aria-hidden="true" />
            </span>
            <strong>{next.title}</strong>
          </Link>
        ) : (
          <span className="article-neighbor-placeholder" aria-hidden="true" />
        )}
      </div>

      {related.length > 0 && (
        <div className="article-related">
          <span className="eyebrow">If this stayed with you</span>
          <h2>Related reading</h2>
          <div className="article-grid article-grid-related">
            {related.map((item) => (
              <ArticleCard article={item} key={item.slug} />
            ))}
          </div>
        </div>
      )}

      <Link className="text-link article-back-link" to="/articles">
        <ArrowLeft size={15} aria-hidden="true" /> Back to all articles
      </Link>
    </nav>
  )
}

export default ArticleNavigation
