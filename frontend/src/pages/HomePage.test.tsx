import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import type { PublicSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import HomePage from './HomePage'

const mocks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  usePublicEvents: vi.fn(),
  usePublicMembershipPlans: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
}))

vi.mock('../features/events/eventQueries', () => ({
  usePublicEvents: mocks.usePublicEvents,
}))

vi.mock('../features/memberships/membershipQueries', () => ({
  usePublicMembershipPlans: mocks.usePublicMembershipPlans,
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

function renderHomePage(
  auth?: AuthContextValue,
  settings: PublicSiteSettings = defaultSiteSettings,
) {
  const page = (
    <MemoryRouter>
      <SiteSettingsContext.Provider value={settings}>
        <HomePage />
      </SiteSettingsContext.Provider>
    </MemoryRouter>
  )
  return render(
    auth ? <AuthContext.Provider value={auth}>{page}</AuthContext.Provider> : page,
  )
}

describe('HomePage', () => {
  beforeEach(() => {
    mocks.useArticles.mockReset()
    mocks.usePublicEvents.mockReset()
    mocks.usePublicMembershipPlans.mockReset()
    mocks.refetch.mockReset()
    mocks.usePublicEvents.mockReturnValue({ data: { results: [] }, isError: false })
    mocks.usePublicMembershipPlans.mockReturnValue({ data: [], isError: false })
  })

  it('renders the landing hero with the cutout, dimensions and buttons', () => {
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
    expect(image).toHaveAttribute('src', '/images/owner-home-cutout.webp')
    expect(image).toHaveAttribute('width', '477')
    expect(image).toHaveAttribute('height', '1116')
    expect(image).toHaveAttribute('loading', 'eager')
    expect(image).toHaveAttribute('fetchpriority', 'high')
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

  it('shows Open the community for signed-in members', () => {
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
    expect(screen.getAllByRole('link', { name: 'Open the community' }).length).toBeGreaterThan(0)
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
    mocks.usePublicMembershipPlans.mockReturnValue({
      data: [
        {
          id: 1,
          name: 'Monthly',
          price: '500.00',
          currency: 'KES',
          durationDays: 30,
          isActive: true,
        },
        {
          id: 2,
          name: 'Annual',
          price: '4500.00',
          currency: 'KES',
          durationDays: 365,
          isActive: true,
        },
      ],
      isError: false,
    })

    renderHomePage()

    expect(screen.getByTestId('featured-article')).toHaveTextContent('Lead Story')
    expect(screen.getAllByTestId('article-card')).toHaveLength(3)
    expect(screen.getAllByTestId('article-card')[0]).toHaveTextContent('Second Story')
    expect(screen.getByText('Latest writing')).toBeInTheDocument()
    expect(screen.getByText('KES 500')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view membership options/i })).toHaveAttribute(
      'href',
      '/membership',
    )
    expect(screen.queryByText(/fictional sample story/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/sample selection/i)).not.toBeInTheDocument()
  })

  it('shows event and shop teasers only when enabled', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    mocks.usePublicEvents.mockReturnValue({
      data: {
        results: [
          {
            id: 1,
            title: 'An evening with The Journal',
            slug: 'evening',
            startAt: '2027-01-10T17:00:00Z',
            location: 'Nairobi',
            venue: '',
          },
        ],
      },
      isError: false,
    })

    const { rerender } = render(
      <MemoryRouter>
        <SiteSettingsContext.Provider
          value={{ ...defaultSiteSettings, eventsEnabled: false, shopEnabled: false }}
        >
          <HomePage />
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    expect(screen.queryByText('An evening with The Journal')).toBeNull()
    expect(screen.queryByText('Shop')).toBeNull()
    expect(screen.queryByText('Events')).toBeNull()

    rerender(
      <MemoryRouter>
        <SiteSettingsContext.Provider
          value={{ ...defaultSiteSettings, eventsEnabled: true, shopEnabled: true }}
        >
          <HomePage />
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    expect(screen.getByText('An evening with The Journal')).toBeInTheDocument()
    expect(screen.getByText('Shop')).toBeInTheDocument()
    expect(screen.getByText('Events')).toBeInTheDocument()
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

    expect(screen.getByTestId('featured-article')).toHaveTextContent('First Story')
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
