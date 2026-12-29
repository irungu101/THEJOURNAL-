import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'

function AboutPage() {
  usePageMeta(
    'About — The Journal',
    'An independent publication built around opinion-led writing and the conversations that grow from it.',
  )
  return (
    <>
      <section className="page-heading">
        <div className="page-heading-inner">
          <span className="eyebrow">A small introduction</span>
          <h1>About this space</h1>
          <p>
            An independent publication in the making, built around opinion-led
            writing and the conversations that grow from it.
          </p>
        </div>
      </section>
      <section className="about-page-content">
        <div className="section-wrap about-page-layout">
          <div className="about-page-copy">
            <h2>A thoughtful place to land, and to meet each other.</h2>
            <p>
              The Journal is a home for writing about Politics &amp; Governance,
              Culture &amp; Society, Social Commentary, Opinion &amp; Criticism,
              Feminism &amp; Womanhood, and Ideas &amp; Reflections.
            </p>
            <p>
              It is also an invitation. Read along, bring your own perspective,
              and help make this a place where curiosity and care can share the
              same table.
            </p>
            <p>
              This introduction is temporary. The creator’s own words,
              biography, and photography can take its place when they are
              ready.
            </p>
            <div className="about-page-actions">
              <Link className="button button-primary" to="/community">
                Find the conversation <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link className="button button-secondary" to="/contact">
                Contact the creator
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

export default AboutPage
