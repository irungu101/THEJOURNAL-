import { ArrowRight } from 'lucide-react'
import { useContext, useState } from 'react'
import { Link } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import FeaturedArticle from '../components/common/FeaturedArticle'
import NewsletterForm from '../components/common/NewsletterForm'
import { AuthContext } from '../features/auth/auth-context'
import { useArticles, useCategories } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'

const CUTOUT_SRC = '/images/owner-home-cutout.webp'
const FALLBACK_SRC = '/images/owner-home.jpg'

function HomePage() {
  usePageMeta(
    'The Journal',
    'Thoughtful writing from Kenya and beyond.',
  )
  const siteSettings = useSiteSettings()
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null
  const [heroSrc, setHeroSrc] = useState(CUTOUT_SRC)
  const [heroFallback, setHeroFallback] = useState(false)

  const headline =
    siteSettings.headline?.trim() ||
    'Essays on power, culture and the lives we share.'
  const paragraph =
    siteSettings.paragraph?.trim() ||
    'Thoughtful writing from Kenya and beyond. Read freely, support with a membership, and join a community that talks back.'

  const creatorName = (siteSettings.creatorName ?? '').trim()
  const creatorBio = (siteSettings.creatorBio ?? '').trim()
  const showWriter = Boolean(creatorName && creatorBio)
  const selectedWork = (Array.isArray(siteSettings.selectedWork) ? siteSettings.selectedWork : [])
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.active !== false)
    .sort((a, b) => (a.item.order ?? a.index) - (b.item.order ?? b.index))
    .map(({ item }) => item)

  const articlesQuery = useArticles({ pageSize: 12, ordering: '-published_at' })
  const articleCards = (articlesQuery.data?.results ?? []).map(toArticleCardData)
  const featuredSlug = (siteSettings.featuredSlug ?? '').trim()
  const featuredStory =
    (featuredSlug ? articleCards.find((article) => article.slug === featuredSlug) : undefined) ??
    articleCards.find((article) => article.featured) ??
    articleCards[0] ??
    null
  const latestArticles = featuredStory
    ? articleCards
        .filter((article) => article.slug !== featuredStory.slug)
        .slice(0, 6)
    : articleCards.slice(0, 6)

  const categoriesQuery = useCategories()
  const chosenCategories = Array.isArray(siteSettings.homepageCategories)
    ? siteSettings.homepageCategories
    : []
  const categories = (categoriesQuery.data ?? []).filter((category) => {
    const count = category.article_count ?? category.articleCount ?? 0
    if (count === 0) return false
    return chosenCategories.length === 0 || chosenCategories.includes(category.slug)
  })

  return (
    <div className="landing-page">
      <section className="ed-home-hero" aria-labelledby="home-title">
        <div className="ed-container">
          <div className="ed-home-hero-grid">
            <div>
              <h1 id="home-title">{headline}</h1>
              <p>{paragraph}</p>
              <div className="ed-home-actions">
                <Link className="btn btn--primary" to="/articles">
                  Read the journal
                  <ArrowRight aria-hidden="true" size={16} />
                </Link>
                {user ? (
                  <Link className="btn btn--secondary" to="/community">
                    Open the community
                  </Link>
                ) : (
                  <Link className="btn btn--secondary" to="/membership">
                    Become a member
                  </Link>
                )}
              </div>
            </div>

            <figure className="ed-home-photo">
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
      </section>

      <section className="ed-section" aria-labelledby="featured-heading">
        <div className="ed-container">
          <div className="ed-section-heading">
            <div>
              <h2 id="featured-heading">Featured essay</h2>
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
                className="btn btn--secondary"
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
        </div>
      </section>

      {latestArticles.length > 0 && (
        <section className="ed-section" aria-labelledby="latest-heading">
          <div className="ed-container">
            <div className="ed-section-heading">
              <div>
                <h2 id="latest-heading">Latest entries</h2>
              </div>
              <Link className="text-link" to="/articles">
                All articles <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
            <div className="ed-list">
              {latestArticles.map((article) => (
                <ArticleCard article={article} key={article.slug} />
              ))}
            </div>
          </div>
        </section>
      )}

      {categories.length > 0 && (
        <section className="ed-section" aria-labelledby="categories-heading">
          <div className="ed-container">
            <h2 id="categories-heading">Categories</h2>
            <ul className="ed-category-row">
              {categories.map((category) => (
                <li key={category.slug}>
                  <Link to={`/articles?category=${encodeURIComponent(category.slug)}`}>
                    {category.name}
                  </Link>
                  <span>
                    {category.article_count ?? category.articleCount}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {selectedWork.length > 0 && (
        <section className="ed-section" aria-labelledby="selected-work-heading">
          <div className="ed-container">
            <h2 id="selected-work-heading">Selected work</h2>
            <ul className="ed-selected-work">
              {selectedWork.map((item, index) => (
                <li key={`${item.url}-${index}`}>
                  {item.image_url && (
                    <img
                      alt=""
                      className="ed-selected-work-image"
                      loading="lazy"
                      src={item.image_url}
                    />
                  )}
                  <a href={item.url}>{item.title}</a>
                  {item.description && <p>{item.description}</p>}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="ed-section" id="newsletter" aria-labelledby="newsletter-heading">
        <div className="ed-container">
          <div className="ed-newsletter">
            <h2 id="newsletter-heading">Newsletter</h2>
            <p>
              Get new essays by email. We use your address only for publication
              updates.
            </p>
            <NewsletterForm />
            <p className="ed-hint">
              Confirm by email to receive publication updates. You can
              unsubscribe at any time.
            </p>
          </div>
        </div>
      </section>

      {showWriter && (
        <section className="ed-section" aria-labelledby="about-heading">
          <div className="ed-container">
            <h2 id="about-heading">About</h2>
            <p>{creatorName}</p>
            <p>{creatorBio}</p>
            <Link className="text-link" to="/about">
              About the writer <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </section>
      )}
    </div>
  )
}

export default HomePage
