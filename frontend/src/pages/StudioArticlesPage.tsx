import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Eye,
  FilePlus2,
  LoaderCircle,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FormField, Input, Select } from '../components/ui/StudioForm'
import {
  useCategories,
  useCreatorArticles,
  useDeleteArticle,
  useUpdateArticle,
} from '../features/articles/articleQueries'
import type {
  ArticlePublicationStatus,
  CreatorArticleListEntry,
} from '../features/articles/articleTypes'
import { ApiError } from '../features/auth/apiClient'
import { formatArticleDate } from '../features/articles/articleUtils'
import { formatMembershipAmount } from '../features/memberships/membershipUtils'
import './StudioArticles.css'

const pageSize = 12

const statusLabels: Record<ArticlePublicationStatus, string> = {
  DRAFT: 'Draft',
  SCHEDULED: 'Scheduled',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
}

function formatUpdatedDate(value: string) {
  if (!value) return 'Not available'
  return formatArticleDate(value)
}

function StudioArticlesPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<ArticlePublicationStatus | ''>('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState('')
  const [pendingArticleId, setPendingArticleId] = useState<number | null>(null)
  const categoriesQuery = useCategories()
  const updateArticle = useUpdateArticle()
  const deleteArticle = useDeleteArticle()
  const filters = useMemo(
    () => ({
      search: search.trim() || undefined,
      status: status || undefined,
      category: category || undefined,
      ordering: '-updated_at',
      page,
      pageSize,
    }),
    [category, page, search, status],
  )
  const articlesQuery = useCreatorArticles(filters)
  const response = articlesQuery.data
  const articles = response?.results ?? []
  const totalPages = Math.max(1, Math.ceil((response?.count ?? 0) / pageSize))

  function updateSearch(value: string) {
    setSearch(value)
    setPage(1)
  }

  function updateStatus(value: string) {
    setStatus(value as ArticlePublicationStatus | '')
    setPage(1)
  }

  function updateCategory(value: string) {
    setCategory(value)
    setPage(1)
  }

  async function changeStatus(
    article: CreatorArticleListEntry,
    nextStatus: ArticlePublicationStatus,
  ) {
    setActionError('')
    setPendingArticleId(article.id)
    try {
      await updateArticle.mutateAsync({
        id: article.id,
        payload: { status: nextStatus },
      })
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The article status could not be updated.',
      )
    } finally {
      setPendingArticleId(null)
    }
  }

  async function removeArticle(article: CreatorArticleListEntry) {
    if (!window.confirm(`Permanently delete “${article.title}”? This cannot be undone.`)) {
      return
    }

    setActionError('')
    setPendingArticleId(article.id)
    try {
      await deleteArticle.mutateAsync(article.id)
      if (articles.length === 1 && page > 1) setPage(page - 1)
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The article could not be deleted.',
      )
    } finally {
      setPendingArticleId(null)
    }
  }

  function confirmUnpublish(article: CreatorArticleListEntry) {
    if (
      window.confirm(
        `Unpublish “${article.title}”? Readers will no longer see it.`,
      )
    ) {
      void changeStatus(article, 'DRAFT')
    }
  }

  function confirmArchive(article: CreatorArticleListEntry) {
    if (window.confirm(`Archive “${article.title}”? It will leave the public publication.`)) {
      void changeStatus(article, 'ARCHIVED')
    }
  }

  function renderActions(article: CreatorArticleListEntry) {
    const isPending = pendingArticleId === article.id
    return (
      <div aria-label={`${article.title} actions`} className="studio-article-actions">
        <Link
          aria-label={`Edit ${article.title}`}
          className="studio-article-icon-action"
          to={`/studio/articles/${article.id}/edit`}
        >
          <Pencil aria-hidden="true" size={15} />
          <span>Edit</span>
        </Link>
        {article.slug && (
          <a
            aria-label={`Preview ${article.title}`}
            className="studio-article-icon-action"
            href={`/articles/${encodeURIComponent(article.slug)}`}
            rel="noreferrer"
            target="_blank"
          >
            <Eye aria-hidden="true" size={15} />
            <span>Preview</span>
          </a>
        )}
        {article.status === 'DRAFT' && (
          <button
            className="studio-article-icon-action"
            disabled={isPending}
            onClick={() => void changeStatus(article, 'PUBLISHED')}
            type="button"
          >
            {isPending ? <LoaderCircle aria-hidden="true" size={15} /> : <Send aria-hidden="true" size={15} />}
            <span>Publish</span>
          </button>
        )}
        {article.status === 'SCHEDULED' && (
          <button
            className="studio-article-icon-action"
            disabled={isPending}
            onClick={() => void changeStatus(article, 'PUBLISHED')}
            type="button"
          >
            {isPending ? <LoaderCircle aria-hidden="true" size={15} /> : <Send aria-hidden="true" size={15} />}
            <span>Publish now</span>
          </button>
        )}
        {article.status === 'PUBLISHED' && (
          <button
            className="studio-article-icon-action"
            disabled={isPending}
            onClick={() => confirmUnpublish(article)}
            type="button"
          >
            <Undo2 aria-hidden="true" size={15} />
            <span>Unpublish</span>
          </button>
        )}
        {article.status === 'PUBLISHED' && (
          <button
            className="studio-article-icon-action"
            disabled={isPending}
            onClick={() => confirmArchive(article)}
            type="button"
          >
            <Archive aria-hidden="true" size={15} />
            <span>Archive</span>
          </button>
        )}
        {article.status === 'ARCHIVED' && (
          <button
            className="studio-article-icon-action"
            disabled={isPending}
            onClick={() => void changeStatus(article, 'DRAFT')}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={15} />
            <span>Restore draft</span>
          </button>
        )}
        <button
          aria-label={`Delete ${article.title}`}
          className="studio-article-icon-action is-destructive"
          disabled={isPending}
          onClick={() => void removeArticle(article)}
          type="button"
        >
          <Trash2 aria-hidden="true" size={15} />
          <span>Delete</span>
        </button>
      </div>
    )
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-articles-page">
      <header className="studio-page-heading studio-articles-heading">
        <div>
          <span className="studio-eyebrow">Publishing</span>
          <h1 id="studio-page-title">Articles</h1>
          <p>Write, review and manage the stories in your publication.</p>
        </div>
        <Link className="studio-primary-action" to="/studio/articles/new">
          <FilePlus2 aria-hidden="true" size={17} />
          Create article
        </Link>
      </header>

      <div className="studio-articles-note">
        Scheduled stories go live automatically at the time you choose.
      </div>

      <div
        aria-label="Article filters"
        className="studio-article-filters"
        role="group"
      >
        <FormField className="studio-article-search" label={<><Search aria-hidden="true" size={17} /><span className="sr-only">Search article titles</span></>}>
          <Input
            aria-label="Search article titles"
            onChange={(event) => updateSearch(event.target.value)}
            placeholder="Search article titles"
            type="search"
            value={search}
          />
        </FormField>
        <FormField label="Status">
          <Select aria-label="Status" onChange={(event) => updateStatus(event.target.value)} value={status}>
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
        </FormField>
        <FormField label="Category">
          <Select
            aria-label="Category"
            onChange={(event) => updateCategory(event.target.value)}
            value={category}
          >
            <option value="">All categories</option>
            {(categoriesQuery.data ?? []).map((item) => (
              <option key={item.slug} value={item.slug}>{item.name}</option>
            ))}
          </Select>
        </FormField>
      </div>

      {actionError && (
        <p className="studio-article-error" role="alert">{actionError}</p>
      )}
      {categoriesQuery.isError && (
        <div className="studio-article-inline-error" role="alert">
          <span>Categories could not be loaded.</span>
          <button onClick={() => void categoriesQuery.refetch()} type="button">
            Try again
          </button>
        </div>
      )}

      {articlesQuery.isLoading ? (
        <div className="studio-article-loading" role="status" aria-live="polite">
          <LoaderCircle aria-hidden="true" className="studio-spin" size={22} />
          Loading publication articles…
        </div>
      ) : articlesQuery.isError ? (
        <div className="studio-article-error-panel" role="alert">
          <h2>Articles are unavailable.</h2>
          <p>
            {articlesQuery.error instanceof ApiError
              ? articlesQuery.error.message
              : 'The article service could not be reached.'}
          </p>
          <button
            className="studio-secondary-action"
            disabled={articlesQuery.isFetching}
            onClick={() => void articlesQuery.refetch()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Try again
          </button>
        </div>
      ) : articles.length === 0 ? (
        <div className="studio-article-empty">
          <h2>{response?.count ? 'No articles match these filters.' : 'No articles yet.'}</h2>
          <p>
            {response?.count
              ? 'Try a different title, status or category.'
              : 'Create an article to begin your publication’s library.'}
          </p>
          {!response?.count && (
            <Link className="studio-secondary-action" to="/studio/articles/new">
              <FilePlus2 aria-hidden="true" size={16} /> Create an article
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="studio-article-results">
            <span>{response?.count ?? 0} {response?.count === 1 ? 'article' : 'articles'}</span>
            <span>Sorted by most recently updated</span>
          </div>
          <section aria-label="Publication articles" className="studio-article-list">
            {articles.map((article) => (
              <article className="studio-article-row" key={article.id}>
                <div className="studio-article-main">
                  <div className="studio-article-title-line">
                    <h2>
                      <Link to={`/studio/articles/${article.id}/edit`}>
                        {article.title}
                      </Link>
                    </h2>
                    <span className={`studio-article-status is-${article.status.toLowerCase()}`}>
                      {statusLabels[article.status]}
                    </span>
                  </div>
                  <p className="studio-article-meta">
                    <span>{article.category?.name || 'Uncategorized'}</span>
                    {article.price && (
                      <span>
                        Individual price: {formatMembershipAmount(article.price, article.currency ?? 'USD')}
                      </span>
                    )}
                    <span>Updated {formatUpdatedDate(article.updatedAt)}</span>
                    <span>{article.views} views in 30 days</span>
                    {article.status === 'SCHEDULED' && article.scheduledAt && (
                      <span>Record date {formatArticleDate(article.scheduledAt)}</span>
                    )}
                    {article.publishedAt && (
                      <span>Published {formatArticleDate(article.publishedAt)}</span>
                    )}
                  </p>
                </div>
                {renderActions(article)}
              </article>
            ))}
          </section>
          {totalPages > 1 && (
            <nav aria-label="Article list pages" className="studio-article-pagination">
              <button
                className="studio-secondary-action"
                disabled={page <= 1 || articlesQuery.isFetching}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                type="button"
              >
                <ChevronLeft aria-hidden="true" size={16} /> Previous
              </button>
              <span>Page {page} of {totalPages}</span>
              <button
                className="studio-secondary-action"
                disabled={page >= totalPages || articlesQuery.isFetching}
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                type="button"
              >
                Next <ChevronRight aria-hidden="true" size={16} />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}

export default StudioArticlesPage
