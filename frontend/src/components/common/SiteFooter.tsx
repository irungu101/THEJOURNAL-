import { Link } from 'react-router-dom'

const copyrightYear = new Date().getFullYear()

function SiteFooter() {
  return (
    <footer className="ed-footer">
      <div className="ed-footer-inner">
        <div>
          <Link className="wordmark" to="/" aria-label="The Journal home">
            <span className="wordmark-mark" aria-hidden="true">
              J
            </span>
            <span className="wordmark-copy">
              <span className="wordmark-name">The Journal</span>
            </span>
          </Link>
          <p>Thoughtful writing and good conversation, gathered in one place.</p>
        </div>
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
            <li>
              <Link to="/terms-of-service">Terms</Link>
            </li>
            <li>
              <Link to="/privacy-policy">Privacy</Link>
            </li>
            <li>
              <Link to="/refund-policy">Refund policy</Link>
            </li>
            <li>
              <Link to="/community-guidelines">Community Guidelines</Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="ed-footer-bottom">
        <span>© {copyrightYear} The Journal.</span>
      </div>
    </footer>
  )
}

export default SiteFooter
