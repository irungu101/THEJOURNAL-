import { ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import { useCommunityDiscussions } from '../features/articles/articleQueries'

const pageSize = 12

function formatDiscussionDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function discussionErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError
    && error.status > 0
    && error.status < 500
    && error.message
  ) {
    return error.message
  }
  return 'The discussion feed could not be loaded. Please try again.'
}

function CommunityPage() {
  const { user } = useAuth()
  const [page, setPage] = useState(1)
  const discussionsQuery = useCommunityDiscussions(page, pageSize)
  const result = discussionsQuery.data
  const pageCount = Math.max(1, Math.ceil((result?.count ?? 0) / pageSize))

  return (
    <>
      <section className="page-heading">
        <div className="page-heading-inner">
          <span className="eyebrow">A place to belong</span>
          <h1>The conversation is just getting started.</h1>
          <p>
            Read recent responses from the publication’s readers and join the
            discussion on the stories that matter to you.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="discussion-heading"
        className="community-hub section-wrap"
        id="discussions"
      >
        <div className="community-hub-heading">
          <div>
            <span className="eyebrow">Open to every reader</span>
            <h2 id="discussion-heading">Recent discussions</h2>
            <p>
              Thoughtful responses to published stories, with links back to the
              full conversation.
            </p>
          </div>
        </div>

        {!user && (
          <p className="community-signin-prompt">
            Want to take part?{' '}
            <Link to={getAuthPath('/login', '/community#discussions')}>
              Log in
            </Link>{' '}
            or{' '}
            <Link to={getAuthPath('/register', '/community#discussions')}>
              create a reader account
            </Link>{' '}
            to comment or reply on a story.
          </p>
        )}

        {discussionsQuery.isPending && (
          <p className="community-feed-state" role="status">
            Loading recent discussions…
          </p>
        )}

        {discussionsQuery.isError && (
          <div className="community-feed-error" role="alert">
            <p>{discussionErrorMessage(discussionsQuery.error)}</p>
            <button
              className="button button-outline"
              disabled={discussionsQuery.isFetching}
              onClick={() => void discussionsQuery.refetch()}
              type="button"
            >
              <RefreshCw size={15} aria-hidden="true" />
              {discussionsQuery.isFetching ? 'Trying again…' : 'Try again'}
            </button>
          </div>
        )}

        {result && (
          <>
            <p
              aria-live="polite"
              className="community-feed-count"
            >
              {result.count.toLocaleString()} discussion
              {result.count === 1 ? '' : 's'}
            </p>

            {result.results.length > 0 ? (
              <div className="community-discussion-list">
                {result.results.map((discussion) => {
                  const articlePath = `/articles/${encodeURIComponent(
                    discussion.article.slug,
                  )}#conversation`
                  const authorName = discussion.author_name || 'Reader'
                  return (
                    <article
                      className="community-discussion-item"
                      id={`discussion-${discussion.id}`}
                      key={discussion.id}
                    >
                      <div className="community-discussion-meta">
                        <span
                          aria-hidden="true"
                          className="comment-avatar"
                        >
                          {authorName.trim().charAt(0).toUpperCase() || 'R'}
                        </span>
                        <div>
                          <strong>{authorName}</strong>
                          <time dateTime={discussion.created_at}>
                            {formatDiscussionDate(discussion.created_at)}
                          </time>
                        </div>
                        <span className="category-label">
                          {discussion.article.category.name}
                        </span>
                      </div>
                      <p className="community-discussion-content">
                        {discussion.content}
                      </p>
                      <footer className="community-discussion-footer">
                        <Link
                          className="community-discussion-article-link"
                          to={articlePath}
                        >
                          On “{discussion.article.title}”
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                        <span className="community-discussion-replies">
                          {discussion.reply_count === 0
                            ? 'No replies yet'
                            : `${discussion.reply_count} ${
                                discussion.reply_count === 1
                                  ? 'reply'
                                  : 'replies'
                              }`}
                        </span>
                      </footer>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="community-feed-empty">
                <h3>No discussions yet.</h3>
                <p>
                  Open a published story to start the conversation with a
                  thoughtful response.
                </p>
                <Link className="button button-primary" to="/articles">
                  Read the latest stories
                </Link>
              </div>
            )}
          </>
        )}

        {result && pageCount > 1 && (
          <nav aria-label="Discussion pages" className="community-feed-pagination">
            <button
              disabled={page <= 1 || discussionsQuery.isFetching}
              onClick={() => setPage(page - 1)}
              type="button"
            >
              <ArrowLeft size={14} aria-hidden="true" /> Previous
            </button>
            <span>
              Page {page} of {pageCount}
            </span>
            <button
              disabled={page >= pageCount || discussionsQuery.isFetching}
              onClick={() => setPage(page + 1)}
              type="button"
            >
              Next <ArrowRight size={14} aria-hidden="true" />
            </button>
          </nav>
        )}
      </section>
    </>
  )
}

export default CommunityPage
