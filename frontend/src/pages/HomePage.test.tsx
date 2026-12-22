import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import HomePage from './HomePage'

const mocks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  usePublicPromotions: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
}))

vi.mock('../features/promotions/promotionQueries', () => ({
  usePublicPromotions: mocks.usePublicPromotions,
}))

vi.mock('../components/common/FeaturedArticle', () => ({
  default: ({ article }: { article: { slug: string; title: string } }) => (
    <div data-testid="featured-article">{article.title}</div>
  ),
}))

vi.mock('../components/common/ArticleCard', () => ({
  default: ({ article }: { article: { slug: string; title: string } }) => (
    <div data-testid="article-card">{article.title}</div>
  ),
}))

vi.mock('../components/common/NewsletterForm', () => ({
  default: () => <div data-testid="newsletter-form" />,
}))

function apiArticle(
  id: number,
  slug: string,
  title: string,
  isFeatured = false,
) {
  return {
    id,
    slug,
    title,
    subtitle: `Subtitle for ${title}`,
    author: { id: 1, email: 'creator@example.com', display_name: 'Creator', role: 'CREATOR' },
    category: { id: 1, name: 'Culture', slug: 'culture', description: '' },
    tags: [],
    status: 'PUBLISHED',
    access_type: 'FREE',
    published_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    is_featured: isFeatured,
    reading_time_minutes: 5,
  }
}

function renderHomePage(auth?: AuthContextValue) {
  const page = (
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>
  )
  return render(
    auth ? <AuthContext.Provider value={auth}>{page}</AuthContext.Provider> : page,
  )
}

describe('HomePage', () => {
  beforeEach(() => {
    mocks.useArticles.mockReset()
    mocks.usePublicPromotions.mockReset()
    mocks.refetch.mockReset()
    mocks.usePublicPromotions.mockReturnValue({
      data: { results: [] },
      isError: false,
    })
  })

  it('renders the landing hero with the owner photo, dimensions and buttons', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage()
    const image = screen.getByAltText('The creator of The Journal')
    expect(image).toHaveAttribute('src', '/images/owner-home.jpg')
    expect(image).toHaveAttribute('width', '800')
    expect(image).toHaveAttribute('height', '1000')
    expect(image).toHaveAttribute('loading', 'eager')
    expect(screen.getByText('A space for the in-between')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Read the latest/i })).toHaveAttribute(
      'href',
      '/articles',
    )
    expect(screen.getByRole('link', { name: 'Become a member' })).toHaveAttribute(
      'href',
      '/membership',
    )
  })

  it('shows Go to Community for signed-in members', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage({
      user: {
        id: 1,
        email: 'member@example.test',
        displayName: 'Member',
        role: 'READER',
        createdAt: '2026-01-01T00:00:00Z',
        isPlatformOwner: false,
        isPublicationManager: false,
        isPrimaryOwner: false,
      },
      isLoading: false,
      authError: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      retrySession: vi.fn(),
    })
    expect(screen.getByRole('link', { name: 'Go to Community' })).toHaveAttribute(
      'href',
      '/community',
    )
    expect(screen.queryByRole('link', { name: 'Become a member' })).toBeNull()
  })

  it('shows a loading state while articles are loading', () => {
    mocks.useArticles.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: true,
      isError: false,
      isFetching: true,
      refetch: mocks.refetch,
    })

    renderHomePage()

    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading the latest writing',
    )
  })

  it('renders the lead story and up to three latest articles from the API', () => {
    mocks.useArticles.mockReturnValue({
      data: {
        results: [
          apiArticle(1, 'lead-story', 'Lead Story', true),
          apiArticle(2, 'second-story', 'Second Story'),
          apiArticle(3, 'third-story', 'Third Story'),
          apiArticle(4, 'fourth-story', 'Fourth Story'),
          apiArticle(5, 'fifth-story', 'Fifth Story'),
        ],
      },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })

    renderHomePage()

    expect(screen.getByTestId('featured-article')).toHaveTextContent(
      'Lead Story',
    )
    expect(screen.getAllByTestId('article-card')).toHaveLength(3)
    expect(screen.getAllByTestId('article-card')[0]).toHaveTextContent('Second Story')
    expect(screen.getByText('Latest writing')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view membership options/i })).toHaveAttribute(
      'href',
      '/membership',
    )
    expect(screen.queryByText(/shop/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/fictional sample story/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/sample selection/i)).not.toBeInTheDocument()
  })

  it('uses the first article as the lead when none is featured', () => {
    mocks.useArticles.mockReturnValue({
      data: {
        results: [
          apiArticle(1, 'first-story', 'First Story'),
          apiArticle(2, 'second-story', 'Second Story'),
        ],
      },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })

    renderHomePage()

    expect(screen.getByTestId('featured-article')).toHaveTextContent(
      'First Story',
    )
    expect(screen.getByTestId('article-card')).toHaveTextContent('Second Story')
  })

  it('shows an error state and retries the article request', () => {
    mocks.useArticles.mockReturnValue({
      data: undefined,
      isPending: false,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: mocks.refetch,
    })

    renderHomePage()

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The writing could not be loaded right now.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('shows an empty state when no articles are published', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })

    renderHomePage()

    expect(screen.getByText(/No stories have been published yet/)).toBeInTheDocument()
    expect(screen.queryByTestId('featured-article')).not.toBeInTheDocument()
    expect(screen.queryByTestId('article-card')).not.toBeInTheDocument()
  })
})
