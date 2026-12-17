import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export type StudioSection =
  | 'overview'
  | 'articles'
  | 'memberships'
  | 'transactions'
  | 'coming-soon'
  | 'unavailable'

interface SectionContent {
  eyebrow: string
  title: string
  description: string
}

const sections: Record<StudioSection, SectionContent> = {
  overview: {
    eyebrow: 'Publication workspace',
    title: 'Studio overview',
    description:
      'Your publication workspace is ready. Overview metrics and management tools have not been implemented yet.',
  },
  articles: {
    eyebrow: 'Publishing',
    title: 'Articles',
    description:
      'Article management is not available yet. No drafts, published stories, or records are shown here.',
  },
  memberships: {
    eyebrow: 'Reader support',
    title: 'Memberships',
    description:
      'Membership management is not available yet. No member records or membership controls are available.',
  },
  transactions: {
    eyebrow: 'Publication finances',
    title: 'Transactions',
    description:
      'Transaction history is not available yet. No payment records or financial figures are shown.',
  },
  'coming-soon': {
    eyebrow: 'In development',
    title: 'Coming soon',
    description:
      'This Studio section is not available yet. Its tools will appear here when they are implemented.',
  },
  unavailable: {
    eyebrow: 'Studio section',
    title: 'Section unavailable',
    description:
      'This Studio section does not exist or is not available yet. No tools or records are provided here.',
  },
}

function StudioSectionPage({ section }: { section: StudioSection }) {
  const content = sections[section]

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">{content.eyebrow}</span>
        <h1 id="studio-page-title">{content.title}</h1>
        <p>{content.description}</p>
      </header>
      <div aria-live="polite" className="studio-placeholder">
        <span className="studio-placeholder-mark" aria-hidden="true">C</span>
        <div>
          <h2>Not implemented</h2>
          <p>
            This workspace currently provides navigation and access protection
            only. It does not display sample data or offer inactive controls.
          </p>
          <Link className="studio-back-link" to="/studio">
            Return to overview <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </div>
      </div>
    </section>
  )
}

export default StudioSectionPage
