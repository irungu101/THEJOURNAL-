import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import Photo from '../components/common/Photo'
import { useArticles, useCategories } from '../features/articles/articleQueries'
import { formatArticleDate, toArticleCardData } from '../features/articles/articleUtils'
import { usePageMeta } from '../hooks/usePageMeta'

const SORT_OPTIONS = [
  { value: '-published_at', label: 'Newest first' },
  { value: 'published_at', label: 'Oldest first' },
  { value: 'title', label: 'Title A–Z' },
] as const

function ArticlesPage() {
  usePageMeta(
    'Stories — The Journal',
    'Read essays, criticism and opinion from The Journal.',
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const urlQuery = searchParams.get('search') ?? ''
  const categoryParam = searchParams.get('category') ?? ''
  const accessParam = searchParams.get('access') ?? ''
  const sortParam = searchParams.get('sort') ?? '-published_at'
  const ordering = SORT_OPTIONS.some((option) => option.value === sortParam)
    ? sortParam
    : '-published_at'
  const pageParam = parseInt(searchParams.get('page') ?? '1', 10)
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam

  const [searchTerm, setSearchTerm] = useState(urlQuery)
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery)
  const [loadedArticles, setLoadedArticles] = useState<ReturnType<typeof toArticleCardData>[]>([])
  const railRef = useRef<HTMLUListElement>(null)

  if (urlQuery !== prevUrlQuery) {
    setPrevUrlQuery(urlQuery)
    setSearchTerm(urlQuery)
  }

  useEffect(() => {
    const handler = setTimeout(() => {
      if (searchTerm.trim() !== urlQuery.trim()) {
        const nextParams = new URLSearchParams(searchParams)
        if (searchTerm.trim()) {
          nextParams.set('search', searchTerm.trim())
        } else {
          nextParams.delete('search')
        }
        nextParams.delete('page')
        setSearchParams(nextParams, { replace: true })
      }
    }, 350)
    return () => clearTimeout(handler)
  }, [searchTerm, urlQuery, searchParams, setSearchParams])

  const { data: categories = [] } = useCategories()

  const latestQuery = useArticles({ pageSize: 12, ordering: '-published_at' })
  const latestCards = useMemo(
    () => (latestQuery.data?.results ?? []).map(toArticleCardData),
    [latestQuery.data],
  )

  const matchingCategory = useMemo(() => {
    if (!categoryParam) return null
    return (
      categories.find(
        (category) =>
          category.slug.toLowerCase() === categoryParam.toLowerCase() ||
          category.name.toLowerCase() === categoryParam.toLowerCase(),
      ) ?? null
    )
  }, [categories, categoryParam])

  const activeCategorySlug = matchingCategory ? matchingCategory.slug : categoryParam

  const {
    data: articlesResponse,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useArticles({
    search: urlQuery.trim() || undefined,
    category: activeCategorySlug || undefined,
    access: accessParam === 'paid' ? 'paid' : undefined,
    ordering,
    page,
  })

  function updateFilter(key: string, value: string) {
    const nextParams = new URLSearchParams(searchParams)
    if (value) {
      nextParams.set(key, value)
    } else {
      nextParams.delete(key)
    }
    if (key !== 'page') {
      nextParams.delete('page')
    }
    setSearchParams(nextParams, { replace: true })
  }

  function clearFilters() {
    const nextParams = new URLSearchParams()
    setSearchTerm('')
    setSearchParams(nextParams, { replace: true })
  }

  const articles = useMemo(() => {
    const rawList = articlesResponse?.results ?? []
    return rawList.map(toArticleCardData)
  }, [articlesResponse])

  const totalCount = articlesResponse?.count ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / 12))

  useEffect(() => {
    if (!articlesResponse) return
    setLoadedArticles((current) => {
      if (page <= 1) return articles
      const known = new Set(current.map((article) => article.slug))
      return [...current, ...articles.filter((article) => !known.has(article.slug))]
    })
  }, [articlesResponse, articles, page])

  const hasActiveFilters = Boolean(
    urlQuery || categoryParam || accessParam || sortParam !== '-published_at',
  )
  const showHeroAndRail = !hasActiveFilters && latestCards.length > 0
  const heroStory =
    latestCards.find((article) => article.featured) ?? latestCards[0] ?? null
  const railStories = latestCards.slice(0, 8)
  const hasMoreArticles = loadedArticles.length < totalCount && page < totalPages
  const showInitialSkeleton = isLoading && loadedArticles.length === 0

  function scrollRail(direction: 1 | -1) {
    const track = railRef.current
    if (!track) return
    track.scrollBy({ left: direction * Math.max(240, track.clientWidth * 0.8), behavior: 'smooth' })
  }

  return (
    <>
      {showHeroAndRail && heroStory && (
        <>
          <section className="pe-stories-hero" aria-label="Featured story">
            <Photo
              alt={heroStory.title}
              className="pe-hero-photo"
              fetchPriority="high"
              loading="eager"
              overlayChildren={
                <>
                  <span className="photo-overlay-deck">{heroStory.excerpt}</span>
                  <Link className="photo-overlay-link" to={`/articles/${heroStory.slug}`}>
                    Read
                  </Link>
                </>
              }
              overlayKicker={heroStory.category}
              overlayTitle={heroStory.title}
              ratio="hero"
              sizes="100vw"
              src={heroStory.photo.src}
              srcSet={heroStory.photo.srcSet}
            />
          </section>

          <section className="pe-rail-band" aria-label="Latest stories">
            <div className="ed-container">
              <div className="pe-rail-head">
                <h2>Latest stories</h2>
                <div className="pe-rail-arrows">
                  <button
                    aria-label="Scroll latest stories left"
                    className="pe-rail-arrow"
                    onClick={() => scrollRail(-1)}
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" size={18} />
                  </button>
                  <button
                    aria-label="Scroll latest stories right"
                    className="pe-rail-arrow"
                    onClick={() => scrollRail(1)}
                    type="button"
                  >
                    <ChevronRight aria-hidden="true" size={18} />
                  </button>
                </div>
              </div>
              <ul className="pe-rail-track" ref={railRef}>
                {railStories.map((article) => (
                  <li key={article.slug}>
                    <Link className="pe-rail-card" to={`/articles/${article.slug}`}>
                      <span className="pe-rail-date">{formatArticleDate(article.publishedAt)}</span>
                      <Photo
                        alt={article.title}
                        ratio="thumbnail"
                        sizes="180px"
                        src={article.photo.src}
                        srcSet={article.photo.srcSet}
                      />
                      <span className="pe-rail-title">{article.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </>
      )}

      <section className="pe-stories-head ed-container" aria-labelledby="stories-heading">
        <h1
          className={showHeroAndRail && heroStory ? 'pe-stories-kicker' : 'pe-stories-title'}
          id="stories-heading"
        >
          Stories
        </h1>
        <p className="pe-stories-intro">
          Independent, opinion-led writing on politics, culture, social life, and
          the questions we carry between them.
        </p>
      </section>

      <section className="articles-content pe-stories-content" id="articles-content">
        <div className="ed-container">
          <div className="article-toolbar pe-toolbar">
            <label className="article-search pe-search-field">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Filter articles</span>
              <input
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search by title or topic"
                type="search"
                value={searchTerm}
              />
            </label>
            <label className="article-sort" htmlFor="article-sort">
              <span>Sort</span>
              <select
                id="article-sort"
                onChange={(event) =>
                  updateFilter(
                    'sort',
                    event.target.value === '-published_at' ? '' : event.target.value,
                  )
                }
                value={ordering}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="result-count" aria-live="polite">
              {totalCount} {totalCount === 1 ? 'story' : 'stories'}
            </span>
          </div>

          <div
            className="pe-tabs"
            role="group"
            aria-label="Filter by category"
          >
            <button
              aria-pressed={!activeCategorySlug}
              className={`pe-tab${!activeCategorySlug ? ' is-active' : ''}`}
              onClick={() => updateFilter('category', '')}
              type="button"
            >
              All topics
            </button>
            {categories.map((item) => (
              <button
                aria-pressed={activeCategorySlug === item.slug}
                className={`pe-tab${activeCategorySlug === item.slug ? ' is-active' : ''}`}
                key={item.slug}
                onClick={() => updateFilter('category', item.slug)}
                type="button"
              >
                {item.name}
              </button>
            ))}
          </div>

          {showInitialSkeleton ? (
            <>
              <p className="sr-only" role="status">
                Loading stories from the journal…
              </p>
              <div aria-hidden="true" className="pe-stories-grid">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div className="article-card article-card-skeleton" key={index}>
                    <div className="skeleton-block skeleton-image" />
                    <div className="article-card-copy">
                      <div className="skeleton-line skeleton-line-short" />
                      <div className="skeleton-line" />
                      <div className="skeleton-line skeleton-line-medium" />
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : isError ? (
            <div className="articles-error pe-state" role="alert">
              <h2>Unable to load stories.</h2>
              <p>
                {error instanceof Error
                  ? error.message
                  : 'The journal service could not be reached. Please check your connection and try again.'}
              </p>
              <button
                className="button button-primary"
                disabled={isFetching}
                onClick={() => void refetch()}
                type="button"
              >
                <RefreshCw size={15} aria-hidden="true" className={isFetching ? 'spin' : ''} />
                Try again
              </button>
            </div>
          ) : loadedArticles.length > 0 ? (
            <>
              <div className="pe-stories-grid" aria-label="Latest articles">
                {loadedArticles.map((article) => (
                  <ArticleCard article={article} key={article.slug} />
                ))}
              </div>
              {hasMoreArticles && (
                <div className="articles-load-more pe-load-more">
                  <button
                    className="button button-outline"
                    disabled={isFetching}
                    onClick={() => updateFilter('page', String(page + 1))}
                    type="button"
                  >
                    {isFetching ? 'Loading more…' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="empty-results pe-empty">
              <h2>No stories found just yet.</h2>
              <p>
                {hasActiveFilters
                  ? 'Try another word or topic, or clear your filters.'
                  : 'New writing will appear here soon. Please check back.'}
              </p>
              {hasActiveFilters && (
                <button className="button button-outline" onClick={clearFilters} type="button">
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  )
}

export default ArticlesPage
