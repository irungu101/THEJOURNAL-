import {
  ArrowRight,
  CheckCircle2,
  MessagesSquare,
  Sparkles,
} from 'lucide-react'
import { useContext, useState } from 'react'
import { Link } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import Container from '../components/common/Container'
import FeaturedArticle from '../components/common/FeaturedArticle'
import { AuthContext } from '../features/auth/auth-context'
import { useArticles } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { formatWholePrice } from '../features/articles/access'
import { usePublicEvents } from '../features/events/eventQueries'
import { usePublicMembershipPlans } from '../features/memberships/membershipQueries'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import './LandingHero.css'

const CUTOUT_SRC = '/images/owner-home-cutout.webp'
const FALLBACK_SRC = '/images/owner-home.jpg'
const STUDIO_CUTOUT_SRC = '/images/owner-studio-cutout.webp'

function formatEventDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function HomePage() {
  usePageMeta(
    'The Journal — A space for the in-between',
    'Thoughtful writing and good conversation, gathered in one place.',
  )
  const siteSettings = useSiteSettings()
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null
  const [heroSrc, setHeroSrc] = useState(CUTOUT_SRC)
  const [heroFallback, setHeroFallback] = useState(false)

  const communityEnabled = siteSettings.communityEnabled !== false
  const creatorName = (siteSettings.creatorName ?? '').trim()
  const creatorBio = (siteSettings.creatorBio ?? '').trim()
  const showWriter = Boolean(creatorName && creatorBio)

  const articlesQuery = useArticles({ pageSize: 12, ordering: '-published_at' })
  const articleCards = (articlesQuery.data?.results ?? []).map(toArticleCardData)
  const featuredStory =
    articleCards.find((article) => article.featured) ?? articleCards[0] ?? null
  const latestArticles = featuredStory
    ? articleCards.filter((article) => article.slug !== featuredStory.slug).slice(0, 3)
    : []

  const plansQuery = usePublicMembershipPlans()
  const activePlans = (plansQuery.data ?? []).filter((plan) => plan.isActive)
  const cheapestPlan = [...activePlans].sort(
    (a, b) => Number(a.price) - Number(b.price),
  )[0]

  const eventsQuery = usePublicEvents(1, siteSettings.eventsEnabled)
  const now = Date.now()
  const nextEvent =
    siteSettings.eventsEnabled
      ? (eventsQuery.data?.results ?? []).find((event) => {
          const time = new Date(event.startAt).getTime()
          return Number.isFinite(time) && time >= now
        }) ?? null
      : null

  return (
    <div className="landing-page">
      <section className="lp-hero" aria-labelledby="home-hero-title">
        <Container>
          <div className="lp-grid">
            <div className="lp-copy">
              <span className="eyebrow">A space for the in-between</span>
              <h1 className="lp-title" id="home-hero-title">
                Essays on power, culture and{' '}
                <span className="lp-title-em">the lives we share.</span>
              </h1>
              <p className="lp-lede">
                Thoughtful writing from Kenya and beyond. Read freely, support with a
                membership, and join a community that talks back.
              </p>
              <div className="hero-buttons lp-cta">
                <Link className="button button-primary lp-cta-primary" to="/articles">
                  Read the latest
                  <ArrowRight aria-hidden="true" className="lp-cta-arrow" size={16} />
                </Link>
                {user ? (
                  <Link className="button button-outline" to="/community">
                    Open the community
                  </Link>
                ) : (
                  <Link className="button button-outline" to="/membership">
                    Become a member
                  </Link>
                )}
              </div>
            </div>

            <div className="lp-stage">
              <span aria-hidden="true" className="lp-arch" />
              <span aria-hidden="true" className="lp-ground-shadow" />
              <figure className="lp-figure">
                <img
                  alt="The creator of The Journal"
                  className={heroFallback ? 'is-fallback' : undefined}
                  decoding="async"
                  fetchPriority="high"
                  height={1116}
                  loading="eager"
                  onError={() => {
                    if (heroSrc === CUTOUT_SRC) {
                      setHeroSrc(FALLBACK_SRC)
                      setHeroFallback(true)
                    }
                  }}
                  src={heroSrc}
                  width={477}
                />
              </figure>
            </div>
          </div>
        </Container>
      </section>

      <section
        className="landing-section landing-featured"
        aria-labelledby="featured-heading"
      >
        <Container>
          <div className="section-heading landing-section-heading">
            <div>
              <span className="eyebrow">Featured essay</span>
              <h2 id="featured-heading">The lead essay</h2>
            </div>
            <Link className="text-link" to="/articles">
              All articles <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
          {articlesQuery.isPending ? (
            <p className="home-articles-state" role="status">
              Loading the latest writing…
            </p>
          ) : articlesQuery.isError ? (
            <div className="home-articles-state" role="alert">
              <p>The writing could not be loaded right now.</p>
              <button
                className="button button-outline"
                disabled={articlesQuery.isFetching}
                onClick={() => void articlesQuery.refetch()}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : featuredStory ? (
            <FeaturedArticle article={featuredStory} />
          ) : (
            <p className="home-articles-state">
              No stories have been published yet. Please check back soon.
            </p>
          )}
        </Container>
      </section>

      {latestArticles.length > 0 && (
        <section
          aria-labelledby="latest-heading"
          className="landing-section landing-latest"
        >
          <Container>
            <div className="section-heading landing-section-heading">
              <div>
                <span className="eyebrow">Fresh from the journal</span>
                <h2 id="latest-heading">Latest writing</h2>
              </div>
              <Link className="text-link" to="/articles">
                View all articles <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
            <div className="article-grid article-grid-home">
              {latestArticles.map((article) => (
                <ArticleCard article={article} key={article.slug} />
              ))}
            </div>
          </Container>
        </section>
      )}

      <section
        aria-labelledby="membership-heading"
        className="landing-section landing-membership"
      >
        <Container>
          <div className="landing-membership-band">
            <div className="landing-membership-copy">
              <span className="eyebrow">A closer read</span>
              <h2 id="membership-heading">Support the work. Read every story.</h2>
              <ul className="landing-benefits">
                <li>
                  <CheckCircle2 aria-hidden="true" size={18} />
                  <span>Every paid essay unlocked for your whole pass</span>
                </li>
                {communityEnabled && (
                  <li>
                    <MessagesSquare aria-hidden="true" size={18} />
                    <span>A members-only community that talks back</span>
                  </li>
                )}
                <li>
                  <Sparkles aria-hidden="true" size={18} />
                  <span>Direct support for independent writing</span>
                </li>
              </ul>
              {cheapestPlan && (
                <p className="landing-price-teaser">
                  From{' '}
                  <strong>
                    {formatWholePrice(cheapestPlan.price, cheapestPlan.currency)}
                  </strong>{' '}
                  for {cheapestPlan.durationDays ?? 30} days
                </p>
              )}
            </div>
            <Link className="button button-light" to="/membership">
              View membership options <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </Container>
      </section>

      {communityEnabled && (
        <section
          aria-labelledby="community-heading"
          className="landing-section landing-community"
        >
          <Container>
            <div className="landing-community-card">
              <div>
                <span className="eyebrow">The conversation</span>
                <h2 id="community-heading">Good writing starts good arguments.</h2>
                <p>
                  Meet other readers in a calm, members-only space to talk about what
                  you just read.
                </p>
              </div>
              <Link
                className="button button-outline"
                to={user ? '/community' : '/login'}
              >
                {user ? 'Open the community' : 'Join the conversation'}
              </Link>
            </div>
          </Container>
        </section>
      )}

      {showWriter && (
        <section
          aria-labelledby="writer-heading"
          className="landing-section lp-writer"
        >
          <Container>
            <div className="lp-writer-card">
              <figure className="lp-writer-arch">
                <img
                  alt={`Portrait of ${creatorName}`}
                  decoding="async"
                  height={1102}
                  loading="lazy"
                  src={STUDIO_CUTOUT_SRC}
                  width={592}
                />
              </figure>
              <div className="lp-writer-copy">
                <span className="eyebrow">Meet the writer</span>
                <h2 id="writer-heading">{creatorName}</h2>
                <p>{creatorBio}</p>
                <Link className="button button-outline" to="/about">
                  About the writer
                </Link>
              </div>
            </div>
          </Container>
        </section>
      )}

      {nextEvent && (
        <section
          aria-labelledby="events-heading"
          className="landing-section landing-events"
        >
          <Container>
            <div className="landing-event-card">
              <div>
                <span className="eyebrow">Next event</span>
                <h2 id="events-heading">{nextEvent.title}</h2>
                <p>
                  {formatEventDate(nextEvent.startAt)}
                  {nextEvent.location || nextEvent.venue
                    ? ` · ${nextEvent.location || nextEvent.venue}`
                    : ''}
                </p>
              </div>
              <Link
                className="button button-primary"
                to={`/events/${encodeURIComponent(nextEvent.slug)}`}
              >
                See the event <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
          </Container>
        </section>
      )}
    </div>
  )
}

export default HomePage
