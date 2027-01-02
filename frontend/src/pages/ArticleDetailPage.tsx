import { ArrowLeft, Clock3, RefreshCw, Share2 } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import EditorialPhoto from '../components/common/EditorialPhoto'
import NewsletterForm from '../components/common/NewsletterForm'
import { getArticleAccessBadge, getArticleAccessSummary } from '../features/articles/access'
import { useReaderAccess } from '../features/articles/ReaderAccessContext'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import ArticleAccessPanel from '../features/articles/components/ArticleAccessPanel'
import ArticleBody from '../features/articles/components/ArticleBody'
import ArticleConversation from '../features/articles/components/ArticleConversation'
import ArticleNavigation from '../features/articles/components/ArticleNavigation'
import { ArticleBookmarkButton } from '../features/articles/components/ArticleBookmarkButton'
import ReadingProgress from '../features/articles/components/ReadingProgress'
import { useArticleBySlug, useArticles } from '../features/articles/articleQueries'
import {
  toArticleCardData,
  getArticlePhoto,
  formatArticleDate,
} from '../features/articles/articleUtils'
import { usePageMeta } from '../hooks/usePageMeta'

function ArticleDetailPage() {
  const { slug } = useParams()
  return <ArticleDetail key={slug} slug={slug} />
}

function ArticleDetail({ slug }: { slug?: string }) {
  const articleBodyRef = useRef<HTMLElement>(null)
  const { isLoading: isAuthLoading, user } = useAuth()
  const { hasActivePass, unlockedSlugs } = useReaderAccess()
  const sessionScope = isAuthLoading
    ? 'resolving'
    : user
      ? `user:${user.id}`
      : 'anonymous'
  const {
    data: article,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useArticleBySlug(slug, sessionScope, !isAuthLoading)

  const categorySlug = article?.category?.slug
  const relatedQuery = useArticles(
    { category: categorySlug, pageSize: 12 },
    Boolean(categorySlug),
  )

  const relatedArticles = useMemo(
    () =>
      (relatedQuery.data?.results ?? [])
        .map(toArticleCardData),
    [relatedQuery.data],
  )

  usePageMeta(
    article?.title ? `${article.title} — The Journal` : 'Article — The Journal',
    article?.subtitle || 'Read the full story on The Journal.',
  )

  if (isAuthLoading || isLoading) {
    return (
      <section className="article-not-found ed-container" role="status" aria-live="polite">
        <span className="eyebrow">Opening the story</span>
        <h1>Loading article…</h1>
      </section>
    )
  }

  if (isError) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <section className="article-not-found ed-container">
          <span className="eyebrow">Not in this issue</span>
          <h1>We couldn’t find that story.</h1>
          <p>It may have moved, or it may not be published yet.</p>
          <Link className="button button-primary" to="/articles">
            <ArrowLeft size={15} aria-hidden="true" /> Back to all articles
          </Link>
        </section>
      )
    }

    return (
      <section className="article-not-found ed-container" role="alert">
        <span className="eyebrow">The journal is unavailable</span>
        <h1>Unable to load this story.</h1>
        <p>
          {error instanceof Error
            ? error.message
            : 'The article service could not be reached.'}
        </p>
        <button
          className="button button-primary"
          disabled={isFetching}
          onClick={() => void refetch()}
          type="button"
        >
          <RefreshCw size={15} aria-hidden="true" />
          Try again
        </button>
        <Link className="text-link article-back-link" to="/articles">
          <ArrowLeft size={15} aria-hidden="true" /> Back to all articles
        </Link>
      </section>
    )
  }

  if (!article) {
    return (
      <section className="article-not-found ed-container" role="alert">
        <span className="eyebrow">The journal is unavailable</span>
        <h1>Unable to load this story.</h1>
        <p>The article service did not return story details. Please try again.</p>
        <button
          className="button button-primary"
          disabled={isFetching}
          onClick={() => void refetch()}
          type="button"
        >
          <RefreshCw size={15} aria-hidden="true" /> Try again
        </button>
        <Link className="text-link article-back-link" to="/articles">
          <ArrowLeft size={15} aria-hidden="true" /> Back to all articles
        </Link>
      </section>
    )
  }

  const accessType = article.access_type
  const accessLabel = getArticleAccessBadge(
    {
      type: accessType,
      price: article.price,
      currency: article.currency,
    },
    {
      hasActivePass,
      hasUnlocked: unlockedSlugs.has(article.slug) || article.has_full_content_access,
    },
  )
  const authorName =
    article.author?.display_name?.trim() ||
    article.author?.displayName?.trim() ||
    'The Journal'
  const categoryName = article.category?.name ?? 'Writing'
  const tags = (article.tags ?? []).map((tag) => tag.name)
  const publishedAt = article.published_at ?? ''
  const updatedAt = article.updated_at ?? ''
  const readingTime = article.reading_time_minutes ?? 1
  const photo = getArticlePhoto(
    article.featured_image_url,
    article.image_caption,
    article.slug,
  )
  const showAccessPanel =
    accessType !== 'FREE' && !article.has_full_content_access && !isAuthLoading
  const tocEntries = article.toc ?? []
  const showContents = tocEntries.length > 0 && (tocEntries.length >= 3 || readingTime >= 8)
  const currentArticle = toArticleCardData({
    id: article.id,
    slug: article.slug,
    title: article.title,
    subtitle: article.subtitle,
    featured_image_url: article.featured_image_url,
    image_caption: article.image_caption,
    author: article.author,
    category: article.category,
    tags: article.tags,
    status: article.status,
    access_type: article.access_type,
    price: article.price,
    currency: article.currency,
    published_at: article.published_at,
    updated_at: article.updated_at,
    is_featured: article.is_featured,
    reading_time_minutes: article.reading_time_minutes,
  })

  return (
    <div className="article-detail-page">
      <ReadingProgress targetRef={articleBodyRef} />
      <article className="article-detail">
        <header className="article-detail-header">
          <div className="article-detail-heading">
            <Link className="article-back-link" to="/articles">
              <ArrowLeft size={15} aria-hidden="true" /> All stories
            </Link>
            <div className="article-badges">
              <span className="category-label">{categoryName}</span>
              <span className="article-access-badge">{accessLabel}</span>
            </div>
            <p className="article-access-summary">
              {getArticleAccessSummary(
                {
                  type: accessType,
                  price: article.price,
                  currency: article.currency,
                },
                {
                  hasActivePass,
                  hasUnlocked:
                    unlockedSlugs.has(article.slug) || article.has_full_content_access,
                  accessDurationDays: article.access_duration_days,
                },
              )}
            </p>
            <h1 id="article-title">{article.title}</h1>
            {article.subtitle && (
              <p className="article-detail-excerpt">{article.subtitle}</p>
            )}
            <div className="article-detail-meta">
              <span>By {authorName}</span>
              {publishedAt && <time dateTime={publishedAt}>{formatArticleDate(publishedAt)}</time>}
              {updatedAt && <span>Updated {formatArticleDate(updatedAt)}</span>}
              <span>
                <Clock3 size={14} aria-hidden="true" />
                {readingTime} min read
              </span>
            </div>
            <div className="article-share-row">
              <ArticleBookmarkButton slug={article.slug} />
              <a
                className="button button-outline"
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(article.title)}&url=${encodeURIComponent(window.location.href)}`}
                rel="noopener noreferrer"
                target="_blank"
              >
                <Share2 aria-hidden="true" size={16} /> Share
              </a>
              <a
                className="button button-outline"
                href={`https://wa.me/?text=${encodeURIComponent(`${article.title} ${window.location.href}`)}`}
                rel="noopener noreferrer"
                target="_blank"
              >
                WhatsApp
              </a>
              <a
                className="button button-outline"
                href={`mailto:?subject=${encodeURIComponent(article.title)}&body=${encodeURIComponent(window.location.href)}`}
              >
                Email
              </a>
            </div>
          </div>
        </header>

        <div className="article-hero">
          <EditorialPhoto
            caption={article.image_caption || photo.alt}
            className="article-feature-photo"
            fetchPriority="high"
            loading="eager"
            photo={photo}
            sizes="(min-width: 1200px) 1136px, calc(100vw - 32px)"
          />
        </div>

        <div className="article-reading-layout">
          {showContents && (
            <aside className="article-reading-aside">
              <span className="pe-aside-label">In this story</span>
              <span className="pe-aside-meta">{readingTime} minutes, at your pace</span>
              <nav aria-label="Table of contents" className="article-toc">
                {tocEntries.map((entry) => (
                  <a href={`#${entry.id}`} key={entry.id}>
                    {entry.text}
                  </a>
                ))}
              </nav>
              {tags.length > 0 && (
                <div className="article-aside-tags">
                  {tags.map((tag) => (
                    <span className="article-aside-tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </aside>
          )}
          <section
            aria-labelledby="article-title"
            className="article-reading-content"
            id="article-content"
            ref={articleBodyRef}
          >
            {showContents && (
              <details className="pe-contents-inline">
                <summary>Contents</summary>
                <nav aria-label="Contents">
                  {tocEntries.map((entry) => (
                    <a href={`#${entry.id}`} key={entry.id}>
                      {entry.text}
                    </a>
                  ))}
                </nav>
              </details>
            )}
            {article.content?.length > 0 ? (
              <ArticleBody content={article.content} />
            ) : (
              <p>This article service did not return readable content.</p>
            )}
            {showAccessPanel && (
              <ArticleAccessPanel
                articleId={article.id}
                accessType={accessType}
                price={article.price}
                currency={article.currency}
                accessDurationDays={article.access_duration_days}
                requiredMembershipPlan={article.required_membership_plan}
              />
            )}
            <section className="pe-author-box" aria-label="About the author">
              <span className="pe-author-avatar" aria-hidden="true">
                {authorName.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <span className="pe-kicker">Written by</span>
                <h2>{authorName}</h2>
                <p>
                  {authorName === 'The Journal'
                    ? 'Reporting and essays from The Journal.'
                    : `More writing by ${authorName} on The Journal.`}
                </p>
                <Link className="pe-underlined-link" to="/about">
                  About The Journal
                </Link>
              </div>
            </section>
          </section>
        </div>

        <div className="article-conversation-wrap">
          <ArticleConversation article={article} />
        </div>

        <section
          className="ed-section pe-newsletter-band"
          aria-labelledby="article-newsletter-heading"
        >
          <div className="pe-newsletter-inner">
            <h2 id="article-newsletter-heading">The Journal newsletter</h2>
            <p>New stories, once a week. Nothing else.</p>
            <NewsletterForm />
          </div>
        </section>
      </article>
      <div className="article-nav-wrap">
        <ArticleNavigation
          article={currentArticle}
          articles={relatedArticles}
          complete={Boolean(
            !relatedQuery.isFetching &&
              relatedQuery.data &&
              relatedQuery.data.count === relatedQuery.data.results.length &&
              !relatedQuery.data.next &&
              !relatedQuery.data.previous,
          )}
        />
      </div>
    </div>
  )
}

export default ArticleDetailPage
