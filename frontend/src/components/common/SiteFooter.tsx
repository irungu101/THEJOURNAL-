import { Link } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { prefetchRoute } from '../../lib/routePrefetch'
import { useSiteSettings } from '../../features/site/SiteSettingsContext'

const copyrightYear = new Date().getFullYear()

function SiteFooter() {
  const { user } = useAuth()
  const siteSettings = useSiteSettings()

  return (
    <footer className="site-footer">
      <div className="section-wrap">
        <div className="footer-main">
          <div className="footer-brand">
            <Link className="wordmark" to="/" aria-label="The Journal home">
              <span className="wordmark-mark" aria-hidden="true">
                J
              </span>
              <span className="wordmark-copy">
                <span className="wordmark-name">The Journal</span>
                <span className="wordmark-caption">A space for the in-between</span>
              </span>
            </Link>
            <p>Thoughtful writing and good conversation, gathered in one place.</p>
          </div>
          <div className="footer-column">
            <h2>Explore</h2>
            <nav className="footer-links" aria-label="Footer navigation">
              <Link to="/articles">Articles</Link>
              <Link to="/about">About</Link>
              <Link to="/contact">Contact</Link>
              <Link to="/community">Community</Link>
              {siteSettings.eventsEnabled && <Link to="/events">Events</Link>}
              {siteSettings.shopEnabled && <Link to="/products">Shop</Link>}
              <Link to="/offers">Offers</Link>
              <Link to="/membership">Membership</Link>
            </nav>
          </div>
          <div className="footer-column">
            <h2>More from The Journal</h2>
            <nav className="footer-links" aria-label="More information">
              <Link to={user ? '/account' : '/login'}>Reader account</Link>
              {siteSettings.eventsEnabled && (
                <Link onMouseEnter={() => prefetchRoute('/events')} onTouchStart={() => prefetchRoute('/events')} to="/events">Events</Link>
              )}
              {siteSettings.shopEnabled && (
                <Link onMouseEnter={() => prefetchRoute('/products')} onTouchStart={() => prefetchRoute('/products')} to="/products">Shop</Link>
              )}
            </nav>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {copyrightYear} The Journal.</span>
          <div className="footer-legal">
            <Link to="/about">About</Link>
            <Link to="/offers">Offers</Link>
            <Link to="/privacy-policy">Privacy policy</Link>
            <Link to="/terms-of-service">Terms of service</Link>
            <Link to="/refund-policy">Refund policy</Link>
            <Link to="/community-guidelines">Community guidelines</Link>
            <Link to="/contact">Contact</Link>
          </div>
        </div>
      </div>
    </footer>
  )
}

export default SiteFooter
