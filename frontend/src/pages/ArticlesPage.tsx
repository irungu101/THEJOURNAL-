import { RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import Container from '../components/common/Container'
import FeaturedArticle from '../components/common/FeaturedArticle'
import { useArticles, useCategories } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { usePageMeta } from '../hooks/usePageMeta'

const SORT_OPTIONS = [
  { value: '-published_at', label: 'Newest first' },
  { value: 'published_at', label: 'Oldest first' },
  { value: 'title', label: 'Title A–Z' },
] as const

function ArticlesPage() {
  usePageMeta(
    'Articles — The Journal',
    'Read essays, criticism and opinion from The Journal.',
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const urlQuery = searchParams.get('search') ?? ''
  const categoryParam = searchParams.get('category') ?? ''
  const sortParam = searchParams.get('sort') ?? '-published_at'
  const ordering = SORT_OPTIONS.some((option) => option.value === sortParam)
    ? sortParam
    : '-published_at'
  const pageParam = parseInt(searchParams.get('page') ?? '1', 10)
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam

  const [searchTerm, setSearchTerm] = useState(urlQuery)
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery)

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
  const featuredStory = page === 1 ? articles.find((article) => article.featured) : undefined
  const remainingArticles = featuredStory
    ? articles.filter((article) => article.slug !== featuredStory.slug)
    : articles
  const hasActiveFilters = Boolean(urlQuery || categoryParam || sortParam !== '-published_at')

  return (
    <>
      <section className="page-heading">
        <Container>
          <span className="eyebrow">Stories to spend time with</span>
          <h1>The writing</h1>
          <p>
            Independent, opinion-led writing on politics, culture, social life,
            and the questions we carry between them.
          </p>
        </Container>
      </section>
      <section className="articles-content" id="articles-content">
        <Container>
          <div className="article-toolbar">
            <label className="article-search">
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
                onChange={(event) => updateFilter('sort', event.target.value === '-published_at' ? '' : event.target.value)}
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

          <div className="article-category-chips" role="group" aria-label="Filter by category">
            <button
              aria-pressed={!activeCategorySlug}
              className={`category-chip${!activeCategorySlug ? ' is-active' : ''}`}
              onClick={() => updateFilter('category', '')}
              type="button"
            >
              All topics
            </button>
            {categories.map((item) => (
              <button
                aria-pressed={activeCategorySlug === item.slug}
                className={`category-chip${activeCategorySlug === item.slug ? ' is-active' : ''}`}
                key={item.slug}
                onClick={() => updateFilter('category', item.slug)}
                type="button"
              >
                {item.name}
              </button>
            ))}
          </div>

          {isLoading ? (
            <>
              <p className="sr-only" role="status">Loading stories from the journal…</p>
              <div aria-hidden="true" className="article-grid article-grid-home">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div className="article-card article-card-skeleton" key={index}>
                    <div className="skeleton-block skeleton-image" />
                    <div className="article-card-copy">
                      <div className="skeleton-line skeleton-line-short" />
                      <div className="skeleton-line" />
                      <div className="skeleton-line" />
                      <div className="skeleton-line skeleton-line-medium" />
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : isError ? (
            <div className="articles-error" role="alert">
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
          ) : remainingArticles.length > 0 || featuredStory ? (
            <>
              {featuredStory && (
                <section aria-label="Featured article" className="articles-featured">
                  <span className="eyebrow">Featured writing</span>
                  <FeaturedArticle article={featuredStory} />
                </section>
              )}
              {remainingArticles.length > 0 && (
                <section aria-label="Latest articles" className="articles-latest">
                  <div className="articles-latest-heading">
                    <h2>Latest writing</h2>
                    <span>Most recent first</span>
                  </div>
                  <div className="article-grid article-grid-home">
                    {remainingArticles.map((article) => (
                      <ArticleCard article={article} key={article.slug} />
                    ))}
                  </div>
                </section>
              )}
              {totalPages > 1 && (
                <nav className="articles-pagination" aria-label="Article pages">
                  <button
                    className="button button-outline"
                    disabled={page <= 1 || isFetching}
                    onClick={() => {
                      updateFilter('page', String(page - 1))
                      document
                        .getElementById('articles-content')
                        ?.scrollIntoView({ behavior: 'smooth' })
                    }}
                    type="button"
                  >
                    Previous
                  </button>
                  <span className="pagination-info">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    className="button button-outline"
                    disabled={page >= totalPages || isFetching}
                    onClick={() => {
                      updateFilter('page', String(page + 1))
                      document
                        .getElementById('articles-content')
                        ?.scrollIntoView({ behavior: 'smooth' })
                    }}
                    type="button"
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          ) : (
            <div className="empty-results">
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
        </Container>
      </section>
    </>
  )
}

export default ArticlesPage
