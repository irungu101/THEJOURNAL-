import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'

interface PlaceholderPageProps {
  eyebrow: string
  title: string
  description: string
  actionLabel: string
  actionTo: string
}

function PlaceholderPage({
  eyebrow,
  title,
  description,
  actionLabel,
  actionTo,
}: PlaceholderPageProps) {
  usePageMeta(`${title} — The Journal`, description)
  return (
    <section className="placeholder-content">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
        <Link className="button button-primary" to={actionTo}>
          {actionLabel} <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

export default PlaceholderPage
