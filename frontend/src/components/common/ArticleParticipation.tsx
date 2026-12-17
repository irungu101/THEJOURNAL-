import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

interface ArticleParticipationProps {
  slug: string
}

function ArticleParticipation({ slug }: ArticleParticipationProps) {
  return (
    <section
      aria-label="Article conversation link"
      className="article-participation"
      id={`${slug}-conversation`}
    >
      <p>Read the story, then share a considered response with other readers.</p>
      <div className="participation-actions">
        <Link
          className="participation-action"
          to={`/articles/${slug}#conversation`}
        >
          Join the conversation
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

export default ArticleParticipation
