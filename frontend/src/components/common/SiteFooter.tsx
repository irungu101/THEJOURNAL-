import { Link } from 'react-router-dom'

const copyrightYear = new Date().getFullYear()

const legalLinks = [
  { label: 'Terms', to: '/terms-of-service' },
  { label: 'Privacy', to: '/privacy-policy' },
  { label: 'Refund policy', to: '/refund-policy' },
  { label: 'Community Guidelines', to: '/community-guidelines' },
] as const

function SiteFooter() {
  return (
    <footer className="ed-footer">
      <div className="ed-footer-inner ed-container">
        <div className="ed-footer-brand">
          <Link className="wordmark" to="/" aria-label="The Journal home">
            <span className="wordmark-mark" aria-hidden="true">
              J
            </span>
            <span className="wordmark-copy">
              <span className="wordmark-name">The Journal</span>
            </span>
          </Link>
          <p>Politics, culture and the ideas shaping everyday life.</p>
        </div>
        <div className="ed-footer-links">
          <div>
            <h2>Read</h2>
            <ul>
              <li>
                <Link to="/articles">Articles</Link>
              </li>
              <li>
                <Link to="/articles#categories">Categories</Link>
              </li>
              <li>
                <Link to="/#newsletter">Newsletter</Link>
              </li>
            </ul>
          </div>
          <div>
            <h2>The site</h2>
            <ul>
              <li>
                <Link to="/about">About</Link>
              </li>
              <li>
                <Link to="/contact">Contact</Link>
              </li>
              <li>
                <Link to="/membership">Membership</Link>
              </li>
            </ul>
          </div>
          <div>
            <h2>Legal</h2>
            <ul>
              {legalLinks.map((link) => (
                <li key={link.to}>
                  <Link to={link.to}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="ed-footer-bottom ed-container">
        <span>© {copyrightYear} The Journal.</span>
        <ul className="ed-footer-legal">
          {legalLinks.map((link) => (
            <li key={link.to}>
              <Link to={link.to}>{link.label}</Link>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  )
}

export default SiteFooter
