import { rememberLoginIntent } from '../../auth/postLoginRedirect'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../auth/apiClient'
import { useAuth } from '../../auth/useAuth'
import { getAuthPath } from '../../auth/returnPath'
import {
  useArticleComments,
  useCreateArticleComment,
} from '../articleQueries'
import type { ArticleComment, ArticleDetailEntry } from '../articleTypes'

interface ArticleConversationProps {
  article: ArticleDetailEntry
}

interface CommentComposerProps {
  parentId?: number
  isSubmitting: boolean
  error: string
  onCancel?: () => void
  onSubmit: (content: string, parentId?: number) => Promise<boolean>
}

interface CommentThread {
  comment: ArticleComment
  replies: ArticleComment[]
}

function getCommentThreads(comments: ArticleComment[]): CommentThread[] {
  const roots = comments.filter((comment) => comment.parent_id === null)
  const repliesByParent = new Map<number, ArticleComment[]>()

  for (const comment of comments) {
    if (comment.parent_id === null) continue
    const replies = repliesByParent.get(comment.parent_id) ?? []
    replies.push(comment)
    repliesByParent.set(comment.parent_id, replies)
  }

  return roots.map((comment) => ({
    comment,
    replies: repliesByParent.get(comment.id) ?? [],
  }))
}

function formatCommentDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function CommentComposer({
  parentId,
  isSubmitting,
  error,
  onCancel,
  onSubmit,
}: CommentComposerProps) {
  const [content, setContent] = useState('')
  const isReply = parentId !== undefined
  const formId = isReply ? `reply-form-${parentId}` : 'comment-form'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitted = await onSubmit(content.trim(), parentId)
    if (submitted) setContent('')
  }

  return (
    <form className="article-comment-form" id={formId} onSubmit={handleSubmit}>
      <label htmlFor={`${formId}-content`}>
        {isReply ? 'Write a reply' : 'Add your comment'}
      </label>
      <textarea
        autoComplete="off"
        id={`${formId}-content`}
        maxLength={4000}
        onChange={(event) => setContent(event.target.value)}
        required
        rows={4}
        value={content}
      />
      {error && <p className="article-comment-error" role="alert">{error}</p>}
      <div className="article-comment-form-actions">
        <button
          className="button button-primary"
          disabled={isSubmitting || !content.trim()}
          type="submit"
        >
          {isSubmitting
            ? 'Posting…'
            : isReply
              ? 'Post reply'
              : 'Post comment'}
        </button>
        {onCancel && (
          <button
            className="button button-outline"
            disabled={isSubmitting}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

function CommentContent({
  comment,
  onReply,
}: {
  comment: ArticleComment
  onReply?: () => void
}) {
  const authorName = comment.author_name || 'Reader'

  return (
    <>
      <span aria-hidden="true" className="comment-avatar">
        {authorName.trim().charAt(0).toUpperCase() || 'R'}
      </span>
      <div className="article-comment-content">
        <div className="comment-byline">
          <strong>{authorName}</strong>
          <time dateTime={comment.created_at}>
            {formatCommentDate(comment.created_at)}
          </time>
        </div>
        <p>{comment.content}</p>
        {onReply && (
          <button
            className="article-comment-reply-button"
            onClick={onReply}
            type="button"
          >
            Reply
          </button>
        )}
      </div>
    </>
  )
}

function ArticleConversation({ article }: ArticleConversationProps) {
  const { user } = useAuth()
  const returnTo = `/articles/${article.slug}#conversation`
  const canLoadDiscussion =
    article.status === 'PUBLISHED' && article.has_full_content_access
  const commentsQuery = useArticleComments(article.slug, canLoadDiscussion)
  const createComment = useCreateArticleComment(article.slug)
  const [replyingTo, setReplyingTo] = useState<number | null>(null)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState(false)
  const isReader = user?.role === 'READER'

  async function handleSubmit(
    content: string,
    parentId?: number,
  ): Promise<boolean> {
    setSubmitError('')
    setSubmitSuccess(false)
    try {
      await createComment.mutateAsync({ content, parentId })
      setReplyingTo(null)
      setSubmitSuccess(true)
      return true
    } catch (error) {
      setSubmitError(
        error instanceof ApiError
          ? error.fieldErrors.content
            ?? error.fieldErrors.parent_id
            ?? error.message
          : 'Your comment could not be posted. Please try again.',
      )
      return false
    }
  }

  if (article.status !== 'PUBLISHED') return null

  if (!article.has_full_content_access) {
    return (
      <section
        aria-labelledby="conversation-title"
        className="article-conversation"
        id="conversation"
      >
        <span className="eyebrow">A thoughtful exchange</span>
        <h2 id="conversation-title">Continue the conversation</h2>
        <p className="article-conversation-signin">
          The discussion is available to readers with full access to this
          article.{' '}
          {!user && (
            <Link
              onClick={() => rememberLoginIntent(returnTo, 'community')}
              to={getAuthPath('/login', returnTo)}
            >
              Log in to check your access
            </Link>
          )}
        </p>
      </section>
    )
  }

  const comments = commentsQuery.data ?? []
  const threads = getCommentThreads(comments)

  return (
    <section
      aria-labelledby="conversation-title"
      className="article-conversation"
      id="conversation"
    >
      <div className="article-conversation-heading">
        <div>
          <span className="eyebrow">A thoughtful exchange</span>
          <h2 id="conversation-title">Continue the conversation</h2>
          <p>Share a considered response with the publication’s readers.</p>
        </div>
      </div>

      <div aria-live="polite" className="article-comment-count">
        {comments.length} {comments.length === 1 ? 'response' : 'responses'}
      </div>

      {commentsQuery.isPending && (
        <p className="article-conversation-status" role="status">
          Loading the discussion…
        </p>
      )}

      {commentsQuery.isError && (
        <div className="article-conversation-error" role="alert">
          <p>The discussion could not be loaded. Please try again.</p>
          <button
            className="button button-outline"
            disabled={commentsQuery.isFetching}
            onClick={() => void commentsQuery.refetch()}
            type="button"
          >
            {commentsQuery.isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {commentsQuery.isSuccess && comments.length === 0 && (
        <div className="article-conversation-empty">
          <h3>No comments yet.</h3>
          <p>Start the conversation with a thoughtful response.</p>
        </div>
      )}

      {commentsQuery.isSuccess && comments.length > 0 && (
        <ul className="article-comment-list">
          {threads.map(({ comment, replies }) => (
            <li className="article-comment-thread" key={comment.id}>
              <div className="article-comment">
                <CommentContent
                  comment={comment}
                  onReply={
                    isReader
                      ? () => {
                          setSubmitError('')
                          setSubmitSuccess(false)
                          setReplyingTo(comment.id)
                        }
                      : undefined
                  }
                />
              </div>

              {replies.length > 0 && (
                <ul
                  aria-label={`Replies to ${comment.author_name || 'Reader'}`}
                  className="article-comment-replies"
                >
                  {replies.map((reply) => (
                    <li className="article-comment" key={reply.id}>
                      <CommentContent comment={reply} />
                    </li>
                  ))}
                </ul>
              )}

              {replyingTo === comment.id && (
                <CommentComposer
                  error={submitError}
                  isSubmitting={createComment.isPending}
                  onCancel={() => setReplyingTo(null)}
                  onSubmit={handleSubmit}
                  parentId={comment.id}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {submitSuccess && (
        <p className="article-comment-success" role="status">
          Your comment has been posted.
        </p>
      )}

      {isReader && (
        <CommentComposer
          error={replyingTo === null ? submitError : ''}
          isSubmitting={createComment.isPending}
          onSubmit={handleSubmit}
        />
      )}

      {!user && (
        <p className="article-conversation-signin">
          <Link
            onClick={() => rememberLoginIntent(returnTo, 'community')}
            to={getAuthPath('/login', returnTo)}
          >
            Log in
          </Link>{' '}
          or{' '}
          <Link
            onClick={() => rememberLoginIntent(returnTo, 'community')}
            to={getAuthPath('/register', returnTo)}
          >
            create an account
          </Link>{' '}
          to comment or reply.
        </p>
      )}

      {user && !isReader && (
        <p className="article-conversation-signin">
          Only reader accounts can comment or reply.
        </p>
      )}
    </section>
  )
}

export default ArticleConversation