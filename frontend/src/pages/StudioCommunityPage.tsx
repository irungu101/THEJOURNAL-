import { ArrowRight, Eye, EyeOff, Search } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import {
  useModerateStudioCommunityComment,
  useStudioCommunityComments,
} from '../features/studio/studioQueries'
import type { StudioCommentStatus } from '../features/studio/studioTypes'
import { formatMembershipDate } from '../features/memberships/membershipUtils'
import StudioChatPanel from './StudioChatPanel'
import StudioCommunityManagePanel from './StudioCommunityManagePanel'
import './StudioCommunity.css'

const pageSize = 20

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Community records are temporarily unavailable.'
}

function StudioCommunityPage() {
  const [searchParams] = useSearchParams()
  const view = searchParams.get('view')
  const [status, setStatus] = useState<StudioCommentStatus | ''>('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const commentsQuery = useStudioCommunityComments({
    status,
    search,
    page,
  })
  const moderateComment = useModerateStudioCommunityComment()

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  async function setCommentStatus(
    id: number,
    nextStatus: StudioCommentStatus,
  ) {
    setActionError('')
    setNotice('')
    try {
      await moderateComment.mutateAsync({ id, status: nextStatus })
      setNotice(
        nextStatus === 'HIDDEN'
          ? 'Comment hidden from public presentation.'
          : 'Comment restored to public presentation.',
      )
    } catch (error) {
      setActionError(errorText(error))
    }
  }

  const result = commentsQuery.data
  const pageCount = Math.max(1, Math.ceil((result?.count ?? 0) / pageSize))

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-community-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Reader conversation</span>
        <h1 id="studio-page-title">Community</h1>
        <p>Review and hide or restore persisted article comments. Moderation is reversible and does not delete records.</p>
      </header>

      <StudioChatPanel initialMode={view === 'inbox' ? 'inbox' : undefined} />

      <StudioCommunityManagePanel
        initialTab={view === 'members' || view === 'reports' ? view : undefined}
      />

      <aside className="studio-community-notice">
        <strong>Article comment moderation</strong>
        <span>
          This moderation queue displays stored comments and replies on articles.
          Hide a comment to remove it from public presentation; restore it at any time.
        </span>
      </aside>

      <StudioSuccessNotice
        notice={notice ? { message: notice } : null}
        onDismiss={() => setNotice('')}
      />

      <div className="studio-community-controls">
        <form className="studio-community-search" onSubmit={submitSearch}>
          <FormField label="Search comments">
            <Input
              aria-label="Search comments"
              id="studio-community-search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Comment, reader, or article"
              type="search"
              value={searchInput}
            />
          </FormField>
          <Button aria-label="Search comments" type="submit" variant="secondary">
            <Search aria-hidden="true" size={16} />
          </Button>
        </form>
        <FormField label="Visibility">
          <Select
            aria-label="Visibility"
            id="studio-community-status"
            onChange={(event) => {
              setStatus(event.target.value as StudioCommentStatus | '')
              setPage(1)
            }}
            value={status}
          >
            <option value="">All comments</option>
            <option value="PUBLISHED">Published</option>
            <option value="HIDDEN">Hidden</option>
          </Select>
        </FormField>
      </div>
      {actionError && <p className="studio-membership-error" role="alert">{actionError}</p>}
      {commentsQuery.isPending && <p className="studio-reader-state" role="status">Loading comments…</p>}
      {commentsQuery.isError && (
        <div className="studio-reader-state studio-reader-error" role="alert">
          {errorText(commentsQuery.error)}
          <button
            className="studio-membership-secondary"
            disabled={commentsQuery.isFetching}
            onClick={() => void commentsQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      )}

      {result && (
        <>
          <p className="studio-community-count" aria-live="polite">
            {result.count.toLocaleString()} comment{result.count === 1 ? '' : 's'}
          </p>
          {result.results.length ? (
            <div className="studio-community-list">
              {result.results.map((comment) => (
                <article className="studio-community-card" key={comment.id}>
                  <header>
                    <div>
                      <strong>{comment.authorName}</strong>
                      <span>
                        <a href={`/articles/${encodeURIComponent(comment.articleSlug)}`}>
                          {comment.articleTitle}
                        </a>
                        {' · '}
                        {formatMembershipDate(comment.createdAt)}
                      </span>
                    </div>
                    <span className={`studio-membership-status is-${comment.status.toLowerCase()}`}>
                      {comment.status === 'PUBLISHED' ? 'Published' : 'Hidden'}
                    </span>
                  </header>
                  <p>{comment.content}</p>
                  {comment.moderationNote && (
                    <small className="studio-community-moderation-note">
                      Last moderation note: {comment.moderationNote}
                    </small>
                  )}
                  <footer>
                    {comment.moderatedAt && (
                      <small>Last moderated {formatMembershipDate(comment.moderatedAt)}</small>
                    )}
                    <button
                      className="studio-membership-secondary"
                      disabled={moderateComment.isPending}
                      onClick={() => {
                        void setCommentStatus(
                          comment.id,
                          comment.status === 'PUBLISHED' ? 'HIDDEN' : 'PUBLISHED',
                        )
                      }}
                      type="button"
                    >
                      {comment.status === 'PUBLISHED'
                        ? <><EyeOff aria-hidden="true" size={15} /> Hide comment</>
                        : <><Eye aria-hidden="true" size={15} /> Restore comment</>}
                    </button>
                  </footer>
                </article>
              ))}
            </div>
          ) : (
            <div className="studio-reader-state">
              No stored comments match this view.
            </div>
          )}
          {pageCount > 1 && (
            <nav aria-label="Comment pages" className="studio-reader-pagination">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} type="button">
                Previous
              </button>
              <span>Page {page} of {pageCount}</span>
              <button disabled={page >= pageCount} onClick={() => setPage(page + 1)} type="button">
                Next <ArrowRight aria-hidden="true" size={14} />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}

export default StudioCommunityPage
