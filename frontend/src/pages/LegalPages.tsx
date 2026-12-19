// TODO(owner): Have this document reviewed by a qualified Kenyan legal
// professional before relying on it for live commercial operations.
import { Link } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'
import './LegalPages.css'

interface LegalPageProps {
  eyebrow: string
  title: string
  updated: string
  children: React.ReactNode
}

function LegalPage({ eyebrow, title, updated, children }: LegalPageProps) {
  usePageMeta(`${title} — The Journal`, `${title} for The Journal.`)
  return (
    <article className="legal-page section-wrap">
      <header className="legal-header">
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p className="legal-updated">Last updated: {updated}</p>
      </header>
      <div className="legal-body">{children}</div>
      <footer className="legal-footer">
        <Link className="button button-outline" to="/">Back to the publication</Link>
      </footer>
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
        <li>Physical or digital products and event tickets where offered.</li>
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
      <h2>Changes and ending access</h2>
      <p>
        We may update these terms and will show the date above. If we end a paid
        service early, we will give a fair refund for the unused period. Nothing
        in these terms limits rights you have under Kenyan law.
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
      <h2>Your rights</h2>
      <p>
        You can ask for a copy of your data, ask us to correct it, or ask us to
        delete your account. Some payment records must be kept for legal
        reasons. To make a request, contact us through the About page.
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
    <LegalPage eyebrow="Legal information" title="Refund Policy" updated="18 December 2026">
      <p>
        Our content is digital and access starts as soon as your payment is
        confirmed. Because of this, completed purchases are generally final.
        This policy explains the fair exceptions.
      </p>
      <h2>When we refund</h2>
      <ul>
        <li>You were charged but did not receive access due to a fault on our side.</li>
        <li>You were charged twice for the same purchase.</li>
        <li>The content or event was cancelled or not delivered as described.</li>
        <li>Kenyan law gives you a right to a refund in your situation.</li>
      </ul>
      <h2>How to ask</h2>
      <p>
        Contact us with your payment reference within 14 days of the payment.
        We review each request and respond as soon as we can. Approved refunds
        go back to the original Paystack payment method.
      </p>
      <h2>Effect of a refund</h2>
      <p>
        When a refund is approved, the related article access, membership pass,
        product or ticket is cancelled, and the community pass ends if it came
        from that payment. Complimentary access granted by the publication is
        not a payment and has no refund value.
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
    </LegalPage>
  )
}
