import { Download, Mail } from 'lucide-react'
import { usePageMeta } from '../hooks/usePageMeta'

function StudioNewsletterPage() {
  usePageMeta('Newsletter — Studio', 'Download newsletter subscribers as a CSV file.')
  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Publication updates</span>
        <h1 id="studio-page-title">Newsletter</h1>
        <p>
          Readers can sign up to the newsletter on the public site. Messages
          cannot be sent from Studio. Download the subscriber list to keep it
          for your records or another email tool.
        </p>
      </header>

      <section aria-labelledby="studio-newsletter-subscribers-title">
        <h2 id="studio-newsletter-subscribers-title">Subscribers</h2>
        <p>
          The CSV file includes each email address, status and the dates the
          address was requested, confirmed or unsubscribed.
        </p>
        <a
          aria-label="Download subscribers as CSV"
          className="button button-primary"
          download
          href="/api/v1/studio/newsletter/subscribers/export/"
        >
          <Download aria-hidden="true" size={15} /> Download subscribers (CSV)
        </a>
      </section>

      <p className="studio-reader-state">
        <Mail aria-hidden="true" size={14} /> Newsletter sending is turned off
        for this publication.
      </p>
    </section>
  )
}

export default StudioNewsletterPage
