import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'
import './LegalPages.css'

interface LegalPageProps {
  eyebrow: string
  title: string
  updated: string
  children: React.ReactNode
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function LegalPage({ eyebrow, title, updated, children }: LegalPageProps) {
  usePageMeta(`${title} — The Journal`, `${title} for The Journal.`)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [contents, setContents] = useState<{ id: string; label: string }[]>([])

  useEffect(() => {
    const headings = Array.from(bodyRef.current?.querySelectorAll('h2') ?? [])
    const items = headings.map((heading) => {
      const label = heading.textContent?.trim() || ''
      const id = slugify(label)
      heading.id = id
      return { id, label }
    })
    setContents(items)
  }, [children])

  return (
    <article className="legal-page">
      <div className="ed-container">
        <div className="ed-measure legal-measure">
          <header className="legal-header">
            <span className="eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            <p className="legal-updated">Last updated: {updated}</p>
          </header>
          {contents.length > 0 && (
            <nav aria-label="Contents" className="legal-toc">
              <h2>Contents</h2>
              <ol>
                {contents.map((item) => (
                  <li key={item.id}>
                    <a href={`#${item.id}`}>{item.label}</a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <div className="legal-body ed-reading-column" ref={bodyRef}>
            {children}
          </div>
          <footer className="legal-footer">
            <Link className="button button-outline" to="/">
              Back to the publication
            </Link>
          </footer>
        </div>
      </div>
    </article>
  )
}

export function TermsOfServicePage() {
  return (
    <LegalPage eyebrow="Legal information" title="Terms of Service" updated="18 December 2026">
      <p>
        The Journal is a small digital publication based in Kenya. These terms
        explain how you use the website, buy access to writing, and take part in
        the members’ community. By creating an account or paying for access you
        agree to these terms.
      </p>
      <h2>Access you can buy</h2>
      <ul>
        <li>Single-article access for a fixed period or for lifetime, shown at checkout.</li>
        <li>Membership passes that unlock all paid articles and the community for the stated number of days.</li>
        <li>Physical products and event tickets where offered.</li>
      </ul>
      <p>
        All payments are one-time payments processed by Paystack. There is no
        automatic renewal and we do not store your card details. Prices are in
        Kenyan shillings unless shown otherwise.
      </p>
      <h2>How access works</h2>
      <p>
        Access is checked by our server. A pass or purchase gives access only to
        the account that bought it. You may not share your account or paid
        articles. We limit accounts to two active sessions at a time; a third
        sign-in ends the oldest session.
      </p>
      <h2>Content and conduct</h2>
      <p>
        You keep responsibility for what you post in the community. You may not
        post unlawful, abusive or spam content, or share paid content outside
        the publication. We may remove content, mute or remove members who
        break these rules.
      </p>
      <h2>All sales are final</h2>
      <p>
        All sales are final for articles, membership passes, shop items and
        event tickets. See our <Link to="/refund-policy">No Refunds policy</Link>.
        Where the platform failed to deliver what was paid for, or where an
        event is cancelled, the owner will handle the matter directly with the
        buyer. By paying, you agree to these terms.
      </p>
      <h2>Collection</h2>
      <p>
        Physical shop orders are collected from the collection point shown in
        the order receipt and at checkout, unless delivery is offered and
        chosen. Bring your collection code or order number. Collection hours
        are shown with the order details.
      </p>
      <h2>Community moderation</h2>
      <p>
        Removing a member from the community removes community access only.
        The account, membership pass, purchases and library stay in place.
        Community removal does not give a refund and does not shorten a paid
        pass.
      </p>
      <h2>Changes and ending access</h2>
      <p>
        We may update these terms and will show the date above. Nothing in
        these terms limits rights you have under Kenyan law.
      </p>
      <h2>Contact</h2>
      <p>Questions about these terms can be sent through the contact details on our About page.</p>
    </LegalPage>
  )
}

export function PrivacyPolicyPage() {
  return (
    <LegalPage eyebrow="Legal information" title="Privacy Policy" updated="18 December 2026">
      <p>
        This policy explains what personal data The Journal collects, why we
        collect it, and how we protect it under the Data Protection Act, 2019
        (Kenya).
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>Account data: your email address, display name, and a hashed password.</li>
        <li>Payment records: amount, currency, reference, status and time of purchase. Card data is handled by Paystack and never reaches our servers.</li>
        <li>Usage data: reading sessions, purchases, passes, community posts and reports.</li>
      </ul>
      <h2>How we use it</h2>
      <p>
        We use your data to give you access to what you paid for, to run the
        community, to prevent sharing and abuse, and to meet legal and
        accounting duties. We do not sell your data.
      </p>
      <h2>Where it is stored</h2>
      <p>
        Account and payment records are stored in a Supabase PostgreSQL database.
        Payments are processed by Paystack. Transactional emails, such as
        password resets and receipts, are sent only when email is configured.
      </p>
      <h2>Your data rights</h2>
      <p>
        Under Kenya&apos;s Data Protection Act 2019 you can ask for a copy of your
        data, ask us to correct it, or ask us to delete your account. Signed-in
        readers can do this from <Link to="/account">your account</Link>: use
        &quot;Download my data&quot; for a copy, or &quot;Delete my account&quot; to remove
        your account. Deleting your account removes your name, email and
        messages; payment, order and ticket records stay for accounting with
        your personal details removed, and active passes get no refund.
      </p>
      <p>
        You can also contact us through the About page. Some payment records
        must be kept for legal and accounting reasons.
      </p>
      <p className="legal-owner-note">
        Note for the owner: have this section and the data rights process reviewed
        by a qualified Kenyan data protection adviser under the Data Protection
        Act, 2019 before relying on it.
      </p>
      <h2>Cookies</h2>
      <p>
        We use a single session cookie to keep you signed in. We do not use
        advertising cookies.
      </p>
    </LegalPage>
  )
}

export function RefundPolicyPage() {
  return (
    <LegalPage eyebrow="Legal information" title="No Refunds policy" updated="20 December 2026">
      <p>
        <strong>All sales are final.</strong> We do not give refunds for
        articles, membership passes, shop items or event tickets. Please read
        this policy before you pay. By paying, you agree to our Terms of Service.
      </p>
      <h2>All sales are final</h2>
      <ul>
        <li>Article purchases, including time-limited and lifetime access, are final.</li>
        <li>Membership passes are final once paid, and start when your payment is confirmed.</li>
        <li>Shop items, including physical goods, are final once paid.</li>
        <li>Event tickets, including free reservations, are final once issued.</li>
      </ul>
      <h2>The one exception</h2>
      <p>
        Where the platform failed to deliver what you paid for, or where the
        owner cancels an event, the owner will handle the matter directly with
        the buyer. Contact the owner through the details on the About page with
        your payment reference. This is handled personally and is not recorded
        as an automatic refund in the system.
      </p>
      <h2>Events that are cancelled</h2>
      <p>
        If an event is cancelled, the event page shows a cancelled notice and
        the owner contacts ticket holders directly to agree what happens next.
        Cancelling an event does not delete it or its records.
      </p>
      <h2>Collection</h2>
      <p>
        Paid shop orders are prepared for collection at the address and hours
        in your order receipt. Bring your collection code or order number.
        Paid orders cannot be cancelled through the site. If there is a problem
        with an order, the owner resolves it directly with the buyer.
      </p>
      <h2>Community membership</h2>
      <p>
        Removing a member from the community removes community access only.
        The account, pass, purchases and library remain untouched. Community
        removal does not give a refund and does not shorten a paid pass.
      </p>
      <h2>Note for the publication owner</h2>
      <p className="legal-owner-note">
        This policy is a plain-language statement for the publication. Consumer
        protection law may give buyers rights that apply regardless of this
        policy. Have this policy reviewed by a qualified professional before you
        rely on it.
      </p>
    </LegalPage>
  )
}

export function CommunityGuidelinesPage() {
  return (
    <LegalPage eyebrow="Community" title="Community Guidelines" updated="18 December 2026">
      <p>
        The members’ community is a place for thoughtful conversation with the
        creator and other members. These guidelines keep it that way.
      </p>
      <h2>Be respectful</h2>
      <p>
        Disagree with ideas, not with people. No harassment, hate speech,
        threats or personal attacks.
      </p>
      <h2>Keep it useful</h2>
      <p>
        No spam, no repeated messages, and no unsolicited advertising. Share
        links only as plain text and explain why they are relevant.
      </p>
      <h2>Protect paid work</h2>
      <p>
        Do not copy or share paid articles, or share your account with anyone
        else. Paid access is for one account only.
      </p>
      <h2>How moderation works</h2>
      <p>
        Messages are plain text and emoji. Members can report a message. The
        creator can remove messages, pin important ones, mute a member for a set
        time, or remove a member from the community. Messages are removed as
        “message removed” and kept for safety records.
      </p>
      <h2>Access</h2>
      <p>
        The community is open while your membership pass is active. When a pass
        ends, access pauses and your history returns when you renew.
      </p>
      <h2>Removal and passes</h2>
      <p>
        Removing a member from the community removes community access only.
        The account, pass, purchases and library stay untouched. Community
        removal does not give a refund and does not shorten a paid pass. All
        sales are final. See our <Link to="/refund-policy">No Refunds policy</Link>.
      </p>
    </LegalPage>
  )
}
