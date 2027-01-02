import { Link } from 'react-router-dom'
import { useSiteSettings } from '../../features/site/SiteSettingsContext'

const copyrightYear = new Date().getFullYear()

const legalLinks = [
  { label: 'Terms', to: '/terms-of-service' },
  { label: 'Privacy', to: '/privacy-policy' },
  { label: 'Refund policy', to: '/refund-policy' },
  { label: 'Community guidelines', to: '/community-guidelines' },
] as const

function SiteFooter() {
  const { siteName, tagline } = useSiteSettings()
  return (
    <footer className="ed-footer pe-footer">
      <div className="ed-footer-inner ed-container">
        <div className="ed-footer-brand">
          <Link className="wordmark pe-footer-wordmark" to="/" aria-label="The Journal home">
            <span className="wordmark-name">{siteName}</span>
          </Link>
          <p className="pe-footer-tagline">{tagline}</p>
        </div>
        <div className="ed-footer-links">
          <div>
            <h2>Read</h2>
            <ul>
              <li>
                <Link to="/articles">Stories</Link>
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
            <h2>The magazine</h2>
            <ul>
              <li>
                <Link to="/about">About</Link>
              </li>
              <li>
                <Link to="/membership">Membership</Link>
              </li>
              <li>
                <Link to="/community">Community</Link>
              </li>
              <li>
                <Link to="/contact">Contact</Link>
              </li>
            </ul>
          </div>
          <div>
            <h2>Small print</h2>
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
