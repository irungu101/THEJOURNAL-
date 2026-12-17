import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../features/auth/apiClient'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import type { ArticleDetailEntry } from '../features/articles/articleTypes'
import ArticleDetailPage from './ArticleDetailPage'

const queryMocks = vi.hoisted(() => ({
  useArticleBySlug: vi.fn(),
  useArticles: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => queryMocks)
vi.mock('../components/common/EditorialPhoto', () => ({
  default: () => null,
}))
vi.mock('../features/articles/components/ArticleBody', () => ({
  default: ({ content }: { content: ArticleDetailEntry['content'] }) => {
    const firstBlock = content[0]
    return (
      <p>{firstBlock && 'text' in firstBlock ? firstBlock.text : ''}</p>
    )
  },
}))
vi.mock('../features/articles/components/ArticleConversation', () => ({
  default: () => <section>Discussion</section>,
}))
vi.mock('../features/articles/components/ArticleNavigation', () => ({
  default: () => null,
}))
vi.mock('../features/articles/components/ReadingProgress', () => ({
  default: () => null,
}))

const article: ArticleDetailEntry = {
  id: 21,
  slug: 'public-story',
  title: 'A readable story',
  subtitle: '',
  content: [{ type: 'paragraph', text: 'Article content' }],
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

const authValue: AuthContextValue = {
  user: null,
  isLoading: false,
  authError: null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  retrySession: vi.fn(),
}

function renderArticlePage(isAuthLoading = false) {
  return render(
    <AuthContext.Provider value={{ ...authValue, isLoading: isAuthLoading }}>
      <MemoryRouter initialEntries={['/articles/public-story']}>
        <Routes>
          <Route path="/articles/:slug" element={<ArticleDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('ArticleDetailPage', () => {
  it('shows loading only while the detail query is pending', () => {
    queryMocks.useArticleBySlug.mockReturnValue({
      isLoading: true,
      isError: false,
    })
    queryMocks.useArticles.mockReturnValue({ isFetching: false })

    renderArticlePage()

    expect(screen.getByRole('status')).toHaveTextContent('Loading article')
  })

  it('waits for reader session resolution before loading the article', () => {
    queryMocks.useArticleBySlug.mockReturnValue({
      isLoading: false,
      isError: false,
    })
    queryMocks.useArticles.mockReturnValue({ isFetching: false })

    renderArticlePage(true)

    expect(screen.getByRole('status')).toHaveTextContent('Loading article')
    expect(queryMocks.useArticleBySlug).toHaveBeenCalledWith(
      'public-story',
      'resolving',
      false,
    )
  })

  it('renders a distinct not-found state for a missing slug', () => {
    queryMocks.useArticleBySlug.mockReturnValue({
      isLoading: false,
      isError: true,
      error: new ApiError('No Article matches the given query.', 404),
    })
    queryMocks.useArticles.mockReturnValue({ isFetching: false })

    renderArticlePage()

    expect(
      screen.getByRole('heading', { name: 'We couldn’t find that story.' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull()
  })

  it('does not present a missing query result as a confirmed 404', () => {
    const refetch = vi.fn()
    queryMocks.useArticleBySlug.mockReturnValue({
      isLoading: false,
      isError: false,
      refetch,
      isFetching: false,
    })
    queryMocks.useArticles.mockReturnValue({ isFetching: false })

    renderArticlePage()
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The article service did not return story details.',
    )
    expect(screen.queryByRole('heading', { name: 'We couldn’t find that story.' }))
      .not.toBeInTheDocument()
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('shows an API error and lets the reader retry', () => {
    const refetch = vi.fn()
    queryMocks.useArticleBySlug.mockReturnValue({
      isLoading: false,
      isError: true,
      error: new ApiError('The article request timed out. Please try again.', 408),
      refetch,
      isFetching: false,
    })
    queryMocks.useArticles.mockReturnValue({ isFetching: false })

    renderArticlePage()
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The article request timed out.',
    )
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('renders the article content when the detail query succeeds', () => {
    queryMocks.useArticleBySlug.mockReturnValue({
      data: article,
      isLoading: false,
      isError: false,
    })
    queryMocks.useArticles.mockReturnValue({
      data: { count: 0, results: [], next: null, previous: null },
      isFetching: false,
    })

    renderArticlePage()

    expect(
      screen.getByRole('heading', { name: 'A readable story' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Article content')).toBeInTheDocument()
    expect(screen.getByText('Discussion')).toBeInTheDocument()
  })

  it('keeps the article readable when the related-articles query fails', () => {
    queryMocks.useArticleBySlug.mockReturnValue({
      data: article,
      isLoading: false,
      isError: false,
    })
    queryMocks.useArticles.mockReturnValue({
      isError: true,
      isFetching: false,
    })

    renderArticlePage()

    expect(
      screen.getByRole('heading', { name: 'A readable story' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Article content')).toBeInTheDocument()
  })
})
