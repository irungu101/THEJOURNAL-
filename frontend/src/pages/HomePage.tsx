import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  MessagesSquare,
  PenLine,
  Sparkles,
  Tag,
  UsersRound,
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

const CUTOUT_SRC = '/images/owner-home-cutout.webp'
const FALLBACK_SRC = '/images/owner-home.jpg'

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

  const proofPoints = [
    { label: 'New essays regularly', icon: PenLine },
    { label: 'Members-only community', icon: UsersRound },
    ...(siteSettings.eventsEnabled ? [{ label: 'Events', icon: CalendarDays }] : []),
    ...(siteSettings.shopEnabled ? [{ label: 'Shop', icon: Tag }] : []),
  ]

  return (
    <div className="landing-page">
      <section className="landing-hero" aria-labelledby="home-hero-title">
        <Container>
          <div className="landing-hero-grid">
            <div className="landing-hero-copy">
              <span className="eyebrow">A space for the in-between</span>
              <h1 id="home-hero-title">
                Essays on power, culture and <em>the lives we share.</em>
              </h1>
              <p className="landing-hero-description">
                Thoughtful writing from Kenya and beyond. Read freely, support with a
                membership, and join a community that talks back.
              </p>
              <div className="hero-buttons landing-hero-buttons">
                <Link className="button button-primary" to="/articles">
                  Read the latest <ArrowRight size={15} aria-hidden="true" />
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
              <ul className="landing-proof-points" aria-label="What you can do here">
                {proofPoints.map((point) => {
                  const Icon = point.icon
                  return (
                    <li key={point.label}>
                      <Icon aria-hidden="true" size={15} />
                      <span>{point.label}</span>
                    </li>
                  )
                })}
              </ul>
            </div>

            <div className="landing-hero-visual">
              <div aria-hidden="true" className="landing-hero-arch" />
              <Sparkles aria-hidden="true" className="landing-accent landing-accent-star" size={26} />
              <span aria-hidden="true" className="landing-accent landing-accent-ring" />
              <figure className="landing-hero-figure">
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
              All articles <ArrowRight size={15} aria-hidden="true" />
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
          className="landing-section landing-latest"
          aria-labelledby="latest-heading"
        >
          <Container>
            <div className="section-heading landing-section-heading">
              <div>
                <span className="eyebrow">Fresh from the journal</span>
                <h2 id="latest-heading">Latest writing</h2>
              </div>
              <Link className="text-link" to="/articles">
                View all articles <ArrowRight size={15} aria-hidden="true" />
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

      <section className="landing-section landing-membership" aria-labelledby="membership-heading">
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
                <li>
                  <MessagesSquare aria-hidden="true" size={18} />
                  <span>A members-only community that talks back</span>
                </li>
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
              View membership options <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </Container>
      </section>

      <section className="landing-section landing-community" aria-labelledby="community-heading">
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
            <Link className="button button-outline" to={user ? '/community' : '/login'}>
              {user ? 'Open the community' : 'Join the conversation'}
            </Link>
          </div>
        </Container>
      </section>

      {nextEvent && (
        <section className="landing-section landing-events" aria-labelledby="events-heading">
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
                See the event <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </Container>
        </section>
      )}
    </div>
  )
}

export default HomePage
