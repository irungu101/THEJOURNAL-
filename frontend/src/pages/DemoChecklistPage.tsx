import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'

const steps = [
  {
    title: '1. Browse the publication',
    body: 'Open the homepage and the articles list. Show covers, excerpts and the reading experience.',
    to: '/',
    action: 'Open homepage',
  },
  {
    title: '2. Hit the paywall',
    body: 'Open a paid article while logged out. Show the preview fade and the two choices: buy this article or get all-access.',
    to: '/articles',
    action: 'Open articles',
  },
  {
    title: '3. Membership page',
    body: 'Show plan cards, “Pay once. No auto-renewal.”, and a signed-in member’s pass banner with the days left.',
    to: '/membership',
    action: 'Open membership',
  },
  {
    title: '4. Member login and community',
    body: 'Log in as a member account (use a complimentary pass from Studio → Readers if needed). Open Community, accept guidelines, send a message, and open “Message the creator”.',
    to: '/community',
    action: 'Open community',
  },
  {
    title: '5. Owner Studio',
    body: 'Show the dashboard, readers, payments/transactions, plans, and the community moderation tools.',
    to: '/studio',
    action: 'Open Studio',
  },
  {
    title: '6. Publish an article',
    body: 'Create an article in Studio → Articles. Use the publish panel to save a draft, publish now, or schedule for later.',
    to: '/studio/articles/new',
    action: 'New article',
  },
  {
    title: '7. Change a price',
    body: 'Edit a published paid article and change its price. Existing buyers keep access and their original amount.',
    to: '/studio/articles',
    action: 'Manage articles',
  },
  {
    title: '8. View earnings',
    body: 'Open Finances and Transactions for totals by category, day/week/month context and CSV export.',
    to: '/studio/finance',
    action: 'Open finances',
  },
]

function DemoChecklistPage() {
  return (
    <section aria-labelledby="demo-checklist-title" className="studio-section-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Internal · Owner only</span>
        <h1 id="demo-checklist-title">Demo checklist</h1>
        <p>
          A short path through the product for the founder demo. Do not make a
          real card payment during the demo: use a complimentary pass from a
          reader’s page in Studio → Readers.
        </p>
      </header>
      <ol className="demo-checklist-list">
        {steps.map((step) => (
          <li key={step.title}>
            <Check aria-hidden="true" size={16} />
            <div>
              <strong>{step.title}</strong>
              <p>{step.body}</p>
              <Link className="text-link" to={step.to}>
                {step.action} <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
          </li>
        ))}
      </ol>
      <aside className="studio-community-notice">
        <strong>Safe demo tip</strong>
        <span>
          Grant complimentary access from Studio → Readers → a reader → Complimentary
          access (demo). It never touches Paystack and never counts in earnings.
        </span>
      </aside>
    </section>
  )
}

export default DemoChecklistPage
