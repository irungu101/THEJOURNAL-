import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import FeaturedArticle from '../components/common/FeaturedArticle'
import { useArticles, useCategories } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { usePageMeta } from '../hooks/usePageMeta'

function ArticlesPage() {
  usePageMeta(
    'Articles — The Journal',
    'Read essays, criticism and opinion from The Journal.',
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const urlQuery = searchParams.get('search') ?? ''
  const categoryParam = searchParams.get('category') ?? ''
  const featuredOnly = searchParams.get('featured') === 'true'
  const pageParam = parseInt(searchParams.get('page') ?? '1', 10)
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam

  const [searchTerm, setSearchTerm] = useState(urlQuery)
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery)

  // Keep local search input synchronized if URL query changes externally
  if (urlQuery !== prevUrlQuery) {
    setPrevUrlQuery(urlQuery)
    setSearchTerm(urlQuery)
  }

  // Debounce search update to URL searchParams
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

  // Fetch categories from backend API
  const { data: categories = [] } = useCategories()

  // Match category slug or fallback
  const matchingCategory = useMemo(() => {
    if (!categoryParam) return null
    return (
      categories.find(
        (c) =>
          c.slug.toLowerCase() === categoryParam.toLowerCase() ||
          c.name.toLowerCase() === categoryParam.toLowerCase(),
      ) ?? null
    )
  }, [categories, categoryParam])

  const activeCategorySlug = matchingCategory ? matchingCategory.slug : categoryParam

  // Fetch articles from backend API
  const {
    data: articlesResponse,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useArticles({
    search: urlQuery.trim() || undefined,
    featured: featuredOnly || undefined,
    category: activeCategorySlug || undefined,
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

  // Map API entries to UI presentation items
  const articles = useMemo(() => {
    const rawList = articlesResponse?.results ?? []
    return rawList.map(toArticleCardData)
  }, [articlesResponse])

  // Client-side filter for featuredOnly
  const displayedArticles = useMemo(() => {
    if (!featuredOnly) return articles
    return articles.filter((a) => a.featured)
  }, [articles, featuredOnly])

  const totalCount = articlesResponse?.count ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / 12))

  const featuredStory = displayedArticles.find((article) => article.featured)
  const remainingArticles = featuredStory
    ? displayedArticles.filter((article) => article.slug !== featuredStory.slug)
    : displayedArticles

  const resultCount = totalCount

  return (
    <>
      <section className="page-heading">
        <div className="page-heading-inner">
          <span className="eyebrow">Stories to spend time with</span>
          <h1>The writing</h1>
          <p>
            Independent, opinion-led writing on politics, culture, social life,
            and the questions we carry between them.
          </p>
        </div>
      </section>
      <section className="articles-content" id="articles-content">
        <div className="section-wrap">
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
            <label className="article-category-filter" htmlFor="article-category">
              <span>Category</span>
              <select
                id="article-category"
                onChange={(event) => updateFilter('category', event.target.value)}
                value={activeCategorySlug}
              >
                <option value="">All topics</option>
                {categories.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="article-featured-filter" htmlFor="featured-only">
              <input
                checked={featuredOnly}
                id="featured-only"
                onChange={(event) =>
                  updateFilter('featured', event.target.checked ? 'true' : '')
                }
                type="checkbox"
              />
              Featured only
            </label>
            <span className="result-count" aria-live="polite">
              {resultCount} {resultCount === 1 ? 'story' : 'stories'}
            </span>
          </div>

          {isLoading ? (
            <div className="articles-loading" role="status" aria-live="polite">
              <div className="loading-spinner" aria-hidden="true" />
              <p>Loading stories from the journal…</p>
            </div>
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
                <RefreshCw
                  size={15}
                  aria-hidden="true"
                  className={isFetching ? 'spin' : ''}
                />
                Try again
              </button>
            </div>
          ) : displayedArticles.length > 0 ? (
            <>
              {featuredStory && (
                <section
                  aria-label="Featured article"
                  className="articles-featured"
                >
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
                  <div className="article-grid">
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
                    <ChevronLeft size={16} aria-hidden="true" />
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
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </nav>
              )}
            </>
          ) : (
            <div className="empty-results">
              <h2>No stories found just yet.</h2>
              <p>Try another word or topic.</p>
            </div>
          )}
        </div>
      </section>
    </>
  )
}

export default ArticlesPage
