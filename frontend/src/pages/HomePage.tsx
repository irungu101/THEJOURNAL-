import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import NewsletterForm from '../components/common/NewsletterForm'
import Photo from '../components/common/Photo'
import { AuthContext } from '../features/auth/auth-context'
import { articleApi } from '../features/articles/articleApi'
import { useArticles, useCategories } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { membershipApi } from '../features/memberships/membershipApi'
import type { MembershipPlan } from '../features/memberships/membershipTypes'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import type { ArticleCardData } from '../types/article'

const GENERIC_ALT = 'Article feature image'

function captionFor(article: ArticleCardData): string | undefined {
  const alt = article.photo.alt?.trim()
  if (!alt || alt === GENERIC_ALT) return undefined
  return alt
}

function creditFor(article: ArticleCardData): string | undefined {
  const photographer = article.photo.photographer?.trim()
  if (!photographer) return undefined
  return `Photo by ${photographer}`
}

function richFormat(amount: number, currency: string): string {
  const code = (currency || 'KES').trim().toUpperCase()
  const rounded = Number.isInteger(amount) ? amount : Number(amount.toFixed(2))
  return `${code} ${rounded.toLocaleString('en-KE')}`
}

function intervalLabel(plan: MembershipPlan): string {
  return plan.billingInterval === 'ANNUAL' ? 'a year' : 'a month'
}

function HomePage() {
  usePageMeta(
    'The Journal',
    'Politics, culture and the ideas shaping everyday life.',
  )
  const siteSettings = useSiteSettings()
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null

  const [plans, setPlans] = useState<MembershipPlan[]>([])
  const [isMember, setIsMember] = useState(false)
  const [pullQuote, setPullQuote] = useState<{ text: string; source: string } | null>(null)

  const articlesQuery = useArticles({ pageSize: 12, ordering: '-published_at' })
  const articleCards = (articlesQuery.data?.results ?? []).map(toArticleCardData)
  const featuredSlug = (siteSettings.featuredSlug ?? '').trim()
  const cover =
    (featuredSlug ? articleCards.find((article) => article.slug === featuredSlug) : undefined) ??
    articleCards.find((article) => article.featured) ??
    articleCards[0] ??
    null
  const others = cover
    ? articleCards.filter((article) => article.slug !== cover.slug)
    : articleCards.slice(0)
  const thisWeek = others.slice(0, 3)
  const featureArticle = others[3] ?? null
  const ideasList = others.slice(4, 7)

  const categoriesQuery = useCategories()
  const chosenCategories = Array.isArray(siteSettings.homepageCategories)
    ? siteSettings.homepageCategories
    : []
  const categories = (categoriesQuery.data ?? []).filter((category) => {
    const count = category.article_count ?? category.articleCount ?? 0
    if (count === 0) return false
    return chosenCategories.length === 0 || chosenCategories.includes(category.slug)
  })
  const categorySections = categories
    .map((category) => ({
      category,
      stories: articleCards
        .filter((article) => article.category === category.name)
        .slice(0, 3),
    }))
    .filter((entry) => entry.stories.length > 0)
    .slice(0, 3)

  const selectedWork = (Array.isArray(siteSettings.selectedWork) ? siteSettings.selectedWork : [])
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.active !== false)
    .sort((a, b) => (a.item.order ?? a.index) - (b.item.order ?? b.index))
    .map(({ item }) => item)

  useEffect(() => {
    let active = true
    try {
      membershipApi
        .getPublicPlans()
        .then((list) => {
          if (active) setPlans(list ?? [])
        })
        .catch(() => {
          if (active) setPlans([])
        })
    } catch {
      setPlans([])
    }
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!user || user.role !== 'READER') {
      setIsMember(false)
      return
    }
    try {
      membershipApi
        .getReaderMemberships(1)
        .then((page) => {
          if (!active) return
          setIsMember(Boolean(page.results?.some((item) => item.isCurrentlyActive)))
        })
        .catch(() => {
          if (active) setIsMember(false)
        })
    } catch {
      setIsMember(false)
    }
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    let active = true
    if (!cover || cover.access.type !== 'FREE') {
      setPullQuote(null)
      return
    }
    try {
      articleApi
        .getArticleBySlug(cover.slug)
        .then((detail) => {
          if (!active || !detail) return
          const usable =
            detail.access_type === 'FREE' &&
            detail.has_full_content_access !== false &&
            Array.isArray(detail.content)
          if (!usable) {
            setPullQuote(null)
            return
          }
          const quoteBlock = detail.content?.find((block) => block.type === 'quote')
          if (quoteBlock && 'text' in quoteBlock && quoteBlock.text?.trim()) {
            setPullQuote({ text: quoteBlock.text.trim(), source: cover.title })
          } else {
            setPullQuote(null)
          }
        })
        .catch(() => {
          if (active) setPullQuote(null)
        })
    } catch {
      setPullQuote(null)
    }
    return () => {
      active = false
    }
  }, [cover?.slug, cover?.access.type, cover?.title])

  const activePlans = plans.filter((plan) => plan.isActive !== false && Number(plan.price) > 0)
  const cheapestPlan = activePlans.reduce<MembershipPlan | undefined>(
    (cheapest, plan) => (!cheapest || Number(plan.price) < Number(cheapest.price) ? plan : cheapest),
    undefined,
  )
  const usdRate = Number(siteSettings.usdRateKes)
  const usdMarkup = Number(siteSettings.usdMarkupPercent)
  const showUsd =
    Boolean(siteSettings.usdDisplayEnabled) && Number.isFinite(usdRate) && usdRate > 0 && cheapestPlan
  const usdEstimate =
    cheapestPlan && showUsd
      ? Number(cheapestPlan.price) / (usdRate * (1 + (Number.isFinite(usdMarkup) ? usdMarkup : 0) / 100))
      : null
  const showMembershipBand = !isMember
  const creatorName = (siteSettings.creatorName ?? '').trim()
  const creatorBio = (siteSettings.creatorBio ?? '').trim()

  return (
    <div className="landing-page pe-home">
      <section className="ed-section pe-cover-band" aria-labelledby="featured-heading">
        <div className="ed-container">
          {articlesQuery.isPending ? (
            <p className="pe-state" role="status">
              Loading the latest writing…
            </p>
          ) : articlesQuery.isError ? (
            <div className="pe-state" role="alert">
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
          ) : cover ? (
            <div className="pe-cover-grid">
              <div className="pe-cover-photo">
                <Photo
                  alt={cover.title}
                  caption={captionFor(cover) ?? cover.category}
                  credit={creditFor(cover)}
                  fetchPriority="high"
                  loading="eager"
                  ratio="cover"
                  sizes="(min-width: 1200px) 680px, (min-width: 900px) 58vw, 100vw"
                  src={cover.photo.src}
                  srcSet={cover.photo.srcSet}
                />
              </div>
              <div className="pe-cover-copy">
                <span className="pe-kicker" id="featured-heading">
                  The cover essay · {cover.category}
                </span>
                <h1 className="pe-cover-title">
                  <Link to={`/articles/${cover.slug}`}>{cover.title}</Link>
                </h1>
                {cover.excerpt && <p className="pe-cover-deck">{cover.excerpt}</p>}
                <p className="pe-cover-excerpt">
                  Read the full essay in The Journal. {cover.author} writes on {cover.category.toLowerCase()}.
                </p>
                <div className="pe-cover-byline">
                  <span>
                    By {cover.author} · {cover.readingTime} min
                  </span>
                  <Link className="pe-underlined-link" to={`/articles/${cover.slug}`}>
                    Read the essay
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <p className="pe-state">No stories have been published yet. Please check back soon.</p>
          )}
        </div>
      </section>

      {cover && thisWeek.length > 0 && (
        <section className="ed-section pe-week-band" aria-labelledby="this-week-heading">
          <div className="ed-container">
            <div className="pe-week-grid">
              <div className="pe-week-intro">
                <h2 id="this-week-heading">This week</h2>
                <p>Three pieces to keep you company over the weekend.</p>
              </div>
              {thisWeek.map((article) => (
                <article className="pe-week-item" key={article.slug}>
                  <span className="pe-kicker">{article.category}</span>
                  <h3>
                    <Link to={`/articles/${article.slug}`}>{article.title}</Link>
                  </h3>
                  <span className="pe-meta">{article.readingTime} min read</span>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {categorySections.map(({ category, stories }) => (
        <section
          aria-labelledby={`category-${category.slug}-heading`}
          className="ed-section pe-category-band"
          key={category.slug}
          id={`category-${category.slug}`}
        >
          <div className="ed-container">
            <div className="pe-section-head">
              <h2 id={`category-${category.slug}-heading`}>{category.name}</h2>
              <Link
                className="pe-underlined-link"
                to={`/articles?category=${encodeURIComponent(category.slug)}`}
              >
                All {category.name}
              </Link>
            </div>
            {stories.length >= 3 ? (
              <div className="pe-category-three">
                {stories.map((article) => (
                  <article className="pe-story-card" key={article.slug}>
                    <Link aria-label={article.title} className="pe-story-photo" to={`/articles/${article.slug}`}>
                      <Photo
                        alt={article.title}
                        ratio="card"
                        sizes="(min-width: 1200px) 360px, (min-width: 800px) 33vw, 100vw"
                        src={article.photo.src}
                        srcSet={article.photo.srcSet}
                      />
                    </Link>
                    <h3>
                      <Link to={`/articles/${article.slug}`}>{article.title}</Link>
                    </h3>
                    <p className="pe-excerpt">{article.excerpt}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="pe-category-two">
                {stories.map((article, index) => (
                  <article
                    className={`pe-story-card ${index === 0 ? 'pe-story-large' : 'pe-story-tall'}`}
                    key={article.slug}
                  >
                    <Link aria-label={article.title} className="pe-story-photo" to={`/articles/${article.slug}`}>
                      <Photo
                        alt={article.title}
                        ratio={index === 0 ? 'cover' : 'portrait'}
                        sizes={
                          index === 0
                            ? '(min-width: 1200px) 670px, (min-width: 800px) 56vw, 100vw'
                            : '(min-width: 1200px) 380px, (min-width: 800px) 36vw, 100vw'
                        }
                        src={article.photo.src}
                        srcSet={article.photo.srcSet}
                      />
                    </Link>
                    <h3>
                      <Link to={`/articles/${article.slug}`}>{article.title}</Link>
                    </h3>
                    <p className="pe-excerpt">{article.excerpt}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      ))}

      {pullQuote && (
        <section className="ed-section pe-quote-band" aria-label="Pull quote">
          <div className="ed-container pe-quote-inner">
            <blockquote className="pe-pull-quote">
              <p>&ldquo;{pullQuote.text}&rdquo;</p>
            </blockquote>
            <p className="pe-quote-source">From {pullQuote.source}</p>
          </div>
        </section>
      )}

      {featureArticle && (
        <section className="ed-section pe-feature-band" aria-label="Feature row">
          <div className="ed-container">
            <div className="pe-feature-grid">
              <article className="pe-feature-story">
                <Link aria-label={featureArticle.title} className="pe-story-photo" to={`/articles/${featureArticle.slug}`}>
                  <Photo
                    alt={featureArticle.title}
                    ratio="portrait"
                    sizes="(min-width: 1200px) 300px, (min-width: 800px) 28vw, 100vw"
                    src={featureArticle.photo.src}
                    srcSet={featureArticle.photo.srcSet}
                  />
                </Link>
                <div className="pe-feature-copy">
                  <span className="pe-kicker">{featureArticle.category}</span>
                  <h3>
                    <Link to={`/articles/${featureArticle.slug}`}>{featureArticle.title}</Link>
                  </h3>
                  <p className="pe-excerpt">{featureArticle.excerpt}</p>
                  <Link className="pe-underlined-link" to={`/articles/${featureArticle.slug}`}>
                    Read in {featureArticle.readingTime} min
                  </Link>
                </div>
              </article>
              <aside className="pe-feature-aside" aria-label="Ideas and reflections">
                <h3 className="pe-aside-title">Ideas and reflections</h3>
                <ul>
                  {ideasList.map((article) => (
                    <li key={article.slug}>
                      <Link to={`/articles/${article.slug}`}>{article.title}</Link>
                      <span className="pe-meta">{article.readingTime} min read</span>
                    </li>
                  ))}
                </ul>
              </aside>
            </div>
          </div>
        </section>
      )}

      {showMembershipBand && (
        <section className="pe-membership-band" aria-labelledby="membership-heading">
          <div className="ed-container pe-membership-inner">
            <h2 id="membership-heading">
              Written independently.
              <br />
              Kept going by readers.
            </h2>
            <div className="pe-membership-copy">
              <p>
                A pass opens every members-only essay, the community and a line to the editor.
                One payment, no automatic renewal.
              </p>
              <div className="pe-membership-actions">
                <Link className="button pe-band-button" to="/membership">
                  {user ? 'Choose a pass' : 'Become a member'}
                </Link>
                {cheapestPlan && (
                  <span className="pe-membership-price">
                    From {richFormat(Number(cheapestPlan.price), cheapestPlan.currency)}{' '}
                    {intervalLabel(cheapestPlan)}
                    {usdEstimate !== null && (
                      <small> ≈ USD {usdEstimate.toFixed(2)}</small>
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="ed-section pe-about-band" aria-labelledby="about-heading">
        <div className="ed-container pe-about-inner">
          <h2 id="about-heading">{creatorName || 'About The Journal'}</h2>
          <div className="pe-about-copy">
            <p>
              {creatorBio ||
                'The Journal is independent writing about politics, culture and the ideas shaping everyday life. Read freely. A membership keeps the work going and opens the community.'}
            </p>
            <div className="pe-about-actions">
              <Link className="pe-underlined-link" to="/about">
                {creatorName ? 'About the editor' : 'Read about The Journal'}
              </Link>
              {user && (
                <Link className="pe-underlined-link" to="/community">
                  Open the community
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      <section
        className="ed-section pe-newsletter-band"
        id="newsletter"
        aria-labelledby="newsletter-heading"
      >
        <div className="ed-container pe-newsletter-inner">
          <h2 id="newsletter-heading">Good journalism deserves readers who care.</h2>
          <p>One line, once a week: the new stories and nothing else.</p>
          <NewsletterForm />
        </div>
      </section>

      {selectedWork.length > 0 && (
        <section className="ed-section pe-selected-band" aria-labelledby="selected-work-heading">
          <div className="ed-container">
            <div className="pe-section-head">
              <h2 id="selected-work-heading">Selected work</h2>
            </div>
            <ul className="pe-selected-work">
              {selectedWork.map((item, index) => (
                <li key={`${item.url}-${index}`}>
                  {item.image_url && (
                    <img alt="" className="pe-selected-work-image" loading="lazy" src={item.image_url} />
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
