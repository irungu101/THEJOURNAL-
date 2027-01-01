import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'

const STUDIO_PHOTO = '/images/owner-studio.jpg'
const HOME_PHOTO = '/images/owner-home.jpg'

function AboutPage() {
  usePageMeta(
    'About — The Journal',
    'An independent publication built around opinion-led writing and the conversations that grow from it.',
  )
  const { creatorName, creatorBio } = useSiteSettings()
  const [photoSrc, setPhotoSrc] = useState(STUDIO_PHOTO)
  const name = (creatorName ?? '').trim()
  const bio = (creatorBio ?? '').trim()

  return (
    <article className="about-page pe-about-page">
      <div className="ed-container pe-page-head">
        <span className="pe-kicker">A small introduction</span>
        <h1>About this space</h1>
      </div>
      <section className="ed-container pe-about-grid" aria-labelledby="about-page-heading">
        <figure className="pe-about-photo">
          <img
            alt={name ? `${name}, creator of The Journal` : 'The creator of The Journal'}
            decoding="async"
            height={1200}
            loading="lazy"
            onError={() => {
              if (photoSrc !== HOME_PHOTO) setPhotoSrc(HOME_PHOTO)
            }}
            src={photoSrc}
            width={960}
          />
        </figure>
        <div className="pe-about-bio">
          <h2 id="about-page-heading">
            {name || 'A thoughtful place to land, and to meet each other.'}
          </h2>
          {bio && <p>{bio}</p>}
          <p>
            The Journal is a home for writing about Politics &amp; Governance, Culture &amp;
            Society, Social Commentary, Opinion &amp; Criticism, Feminism &amp; Womanhood, and
            Ideas &amp; Reflections.
          </p>
          <p>
            It is also an invitation. Read along, bring your own perspective, and help make this a
            place where curiosity and care can share the same table.
          </p>
          <div className="pe-about-actions">
            <Link className="button button-primary" to="/community">
              Find the conversation <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link className="button button-outline" to="/contact">
              Contact the creator
            </Link>
          </div>
        </div>
      </section>
    </article>
  )
}

export default AboutPage
