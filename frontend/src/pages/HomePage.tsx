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
    'Politics, culture and the ideas shaping everyday life.',
  )
  const siteSettings = useSiteSettings()
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null
  const [heroFallback, setHeroFallback] = useState(false)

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
  const secondaryStories = latestArticles.slice(0, 3)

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
    <div className="landing-page benchmark-home">
      <section className="ed-section home-lead-band" aria-labelledby="featured-heading">
        <div className="ed-container ed-home-container">
          <div className="home-cover">
            <p className="home-cover-kicker">Independent writing from Nairobi and beyond</p>
            <h1 className="home-cover-statement">
              Stories about the world we&rsquo;re living in.
            </h1>
            <p className="home-cover-deck">
              Politics, culture and the ideas shaping everyday life.
            </p>
          </div>

          <div className="ed-section-heading home-rule-heading">
            <div>
              <h2 id="featured-heading">The lead story</h2>
            </div>
            <Link className="text-link" to="/articles">
              All stories <ArrowRight aria-hidden="true" size={15} />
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
            <div className="home-lead-grid">
              <div className="home-lead-main">
                <FeaturedArticle article={featuredStory} />
              </div>
              {secondaryStories.length > 0 && (
                <aside aria-label="More stories" className="home-lead-aside">
                  <span className="pr-eyebrow">More to read</span>
                  <ul className="home-secondary-list">
                    {secondaryStories.map((article) => (
                      <li key={article.slug}>
                        <Link className="home-secondary-link" to={`/articles/${article.slug}`}>
                          <span className="home-secondary-meta">
                            {article.category} · {article.readingTime} min read
                          </span>
                          <span className="home-secondary-title">{article.title}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </aside>
              )}
            </div>
          ) : (
            <p className="home-articles-state">
              No stories have been published yet. Please check back soon.
            </p>
          )}
        </div>
      </section>

      {latestArticles.length > 0 && (
        <section className="ed-section home-recent-band" aria-labelledby="latest-heading">
          <div className="ed-container ed-home-container">
            <div className="ed-section-heading">
              <div>
                <h2 id="latest-heading">Latest stories</h2>
              </div>
              <Link className="text-link" to="/articles">
                Read everything <ArrowRight aria-hidden="true" size={15} />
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
        <section className="ed-section home-category-band" aria-labelledby="categories-heading">
          <div className="ed-container ed-home-container">
            <div className="ed-section-heading">
              <div>
                <h2 id="categories-heading">Browse by subject</h2>
              </div>
            </div>
            <ul className="ed-category-row home-category-grid">
              {categories.map((category) => {
                const categoryTitles = articleCards
                  .filter((article) => article.category === category.name)
                  .slice(0, 3)
                const count = category.article_count ?? category.articleCount ?? 0
                return (
                  <li className="home-category-block" key={category.slug}>
                    <h3>
                      <Link to={`/articles?category=${encodeURIComponent(category.slug)}`}>
                        {category.name}
                      </Link>
                    </h3>
                    <span className="home-category-count">
                      {count} {count === 1 ? 'story' : 'stories'}
                    </span>
                    {categoryTitles.length > 0 && (
                      <ul className="home-category-titles">
                        {categoryTitles.map((article) => (
                          <li key={article.slug}>
                            <Link to={`/articles/${article.slug}`}>{article.title}</Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}

      <section className="ed-section home-creator-band" aria-labelledby="about-heading">
        <div className="ed-container ed-home-container">
          <div className="home-creator-card">
            <img
              alt="The creator of The Journal"
              className="home-creator-photo"
              decoding="async"
              height={1116}
              loading="lazy"
              onError={() => setHeroFallback(true)}
              src={heroFallback ? FALLBACK_SRC : CUTOUT_SRC}
              width={477}
            />
            <div className="home-creator-copy">
              <h2 id="about-heading">From the editor</h2>
              {showWriter ? (
                <>
                  <p className="home-creator-name">{creatorName}</p>
                  <p>{creatorBio}</p>
                </>
              ) : (
                <p>
                  The Journal is independent writing about politics, culture and
                  the ideas shaping everyday life. Read freely. If the work
                  matters to you, a membership keeps it going and opens the
                  community.
                </p>
              )}
              <div className="home-creator-actions">
                {showWriter && (
                  <Link className="text-link" to="/about">
                    About the writer <ArrowRight aria-hidden="true" size={15} />
                  </Link>
                )}
                {user ? (
                  <Link className="btn btn--secondary" to="/community">
                    Open the community
                  </Link>
                ) : (
                  <Link className="btn btn--primary" to="/membership">
                    Become a member
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ed-section home-newsletter-band" id="newsletter" aria-labelledby="newsletter-heading">
        <div className="ed-container ed-home-container">
          <div className="ed-newsletter">
            <h2 id="newsletter-heading">Good journalism deserves readers who care.</h2>
            <p>
              One email a week with the new stories. No noise, and you can leave
              at any time.
            </p>
            <NewsletterForm />
          </div>
        </div>
      </section>

      {selectedWork.length > 0 && (
        <section className="ed-section" aria-labelledby="selected-work-heading">
          <div className="ed-container ed-home-container">
            <div className="ed-section-heading">
              <h2 id="selected-work-heading">Selected work</h2>
            </div>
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
    </div>
  )
}

export default HomePage
