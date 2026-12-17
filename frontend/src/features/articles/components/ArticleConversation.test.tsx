import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/auth-context'
import type { AuthContextValue, ReaderProfile } from '../../auth/authTypes'
import type { ArticleComment, ArticleDetailEntry } from '../articleTypes'
import ArticleConversation from './ArticleConversation'

const article: ArticleDetailEntry = {
  id: 21,
  slug: 'public-story',
  title: 'Public story',
  subtitle: '',
  content: [],
  has_full_content_access: true,
  featured_image_url: '',
  image_caption: '',
  image_attribution: '',
  author: {
    id: 1,
    email: 'creator@example.test',
    role: 'CREATOR',
  },
  category: {
    id: 1,
    name: 'Essays',
    slug: 'essays',
    description: '',
  },
  tags: [],
  status: 'PUBLISHED',
  access_type: 'FREE',
  seo_title: '',
  seo_description: '',
  published_at: '2026-01-01T12:00:00Z',
  updated_at: '2026-01-01T12:00:00Z',
  is_featured: false,
  reading_time_minutes: 1,
}

const reader: ReaderProfile = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER',
  createdAt: '2026-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

const parentComment: ArticleComment = {
  id: 12,
  parent_id: null,
  author_name: 'Mina',
  content: 'Parent comment',
  created_at: '2026-01-01T12:00:00Z',
  updated_at: '2026-01-01T12:00:00Z',
}

function authValue(user: ReaderProfile | null): AuthContextValue {
  return {
    user,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
  }
}

function renderConversation(user: ReaderProfile | null, item = article) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue(user)}>
        <MemoryRouter initialEntries={[`/articles/${item.slug}`]}>
          <ArticleConversation article={item} />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('ArticleConversation', () => {
  it('displays replies under their parent and prompts visitors to log in', async () => {
    const reply: ArticleComment = {
      id: 13,
      parent_id: parentComment.id,
      author_name: 'Sam',
      content: 'Reply body',
      created_at: '2026-01-01T13:00:00Z',
      updated_at: '2026-01-01T13:00:00Z',
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse([parentComment, reply])),
    )

    renderConversation(null)

    expect(await screen.findByText('Parent comment')).toBeInTheDocument()
    expect(screen.getByText('Reply body')).toBeInTheDocument()
    expect(
      screen.getByRole('list', { name: 'Replies to Mina' }),
    ).toContainElement(screen.getByText('Reply body'))
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute(
      'href',
      '/login?next=%2Farticles%2Fpublic-story%23conversation',
    )
  })

  it('shows loading and empty discussion states', async () => {
    let resolveFetch: ((response: Response) => void) | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve
          }),
      ),
    )

    renderConversation(null)

    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading the discussion',
    )
    resolveFetch?.(jsonResponse([]))
    expect(await screen.findByText('No comments yet.')).toBeInTheDocument()
  })

  it('lets visitors retry when the discussion request fails', async () => {
    const user = userEvent.setup()
    let requests = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        requests += 1
        return requests === 1
          ? jsonResponse({ detail: 'Unavailable.' }, 503)
          : jsonResponse([])
      }),
    )

    renderConversation(null)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The discussion could not be loaded',
    )
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No comments yet.')).toBeInTheDocument()
    expect(requests).toBe(2)
  })

  it('submits a reply and refreshes the article discussion', async () => {
    const user = userEvent.setup()
    let listRequests = 0
    let submittedBody: Record<string, unknown> | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/auth/csrf/')) {
          return jsonResponse({ csrf_token: 'csrf-test' })
        }
        if (init?.method === 'POST') {
          submittedBody = JSON.parse(String(init.body)) as Record<string, unknown>
          return jsonResponse({
            id: 14,
            parent_id: parentComment.id,
            author_name: reader.displayName,
            content: 'A new reply',
            created_at: '2026-01-01T14:00:00Z',
            updated_at: '2026-01-01T14:00:00Z',
          }, 201)
        }
        listRequests += 1
        return jsonResponse(
          listRequests === 1
            ? [parentComment]
            : [
                parentComment,
                {
                  id: 14,
                  parent_id: parentComment.id,
                  author_name: reader.displayName,
                  content: 'A new reply',
                  created_at: '2026-01-01T14:00:00Z',
                  updated_at: '2026-01-01T14:00:00Z',
                },
              ],
        )
      }),
    )

    renderConversation(reader)
    await screen.findByText('Parent comment')
    await user.click(screen.getByRole('button', { name: 'Reply' }))
    await user.type(screen.getByLabelText('Write a reply'), 'A new reply')
    await user.click(screen.getByRole('button', { name: 'Post reply' }))

    expect(await screen.findByText('A new reply')).toBeInTheDocument()
    await waitFor(() => expect(listRequests).toBe(2))
    expect(submittedBody).toEqual({
      content: 'A new reply',
      parent_id: parentComment.id,
    })
    expect(screen.getByText('Your comment has been posted.')).toBeInTheDocument()
  })

  it('shows server validation errors on the comment form', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/auth/csrf/')) {
          return jsonResponse({ csrf_token: 'csrf-test' })
        }
        if (init?.method === 'POST') {
          return jsonResponse(
            { content: ['Please revise this comment.'] },
            400,
          )
        }
        return jsonResponse([])
      }),
    )

    renderConversation(reader)
    await screen.findByText('No comments yet.')
    await user.type(screen.getByLabelText('Add your comment'), 'A comment')
    await user.click(screen.getByRole('button', { name: 'Post comment' }))

    expect(
      await screen.findByText('Please revise this comment.'),
    ).toBeInTheDocument()
  })

  it('does not request or display comments without full article access', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    renderConversation(null, { ...article, has_full_content_access: false })

    expect(
      screen.getByText(/discussion is available to readers with full access/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Log in to check your access' }))
      .toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('hides discussion on unpublished articles', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { container } = renderConversation(null, { ...article, status: 'DRAFT' })

    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
