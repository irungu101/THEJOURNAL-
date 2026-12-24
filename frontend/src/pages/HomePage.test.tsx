import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
  useCategories: vi.fn(),
  usePublicEvents: vi.fn(),
  usePublicMembershipPlans: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
  useCategories: mocks.useCategories,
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
    mocks.useCategories.mockReset()
    mocks.usePublicEvents.mockReset()
    mocks.usePublicMembershipPlans.mockReset()
    mocks.refetch.mockReset()
    mocks.useCategories.mockReturnValue({ data: [] })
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
    expect(screen.queryByText('Latest essay')).not.toBeInTheDocument()
  })

  it('marks the arch, giant word and badge as decorative', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage()

    const giant = screen.getByText('THE JOURNAL')
    expect(giant).toHaveAttribute('aria-hidden', 'true')
    const arch = document.querySelector('.lp-arch')
    expect(arch).toHaveAttribute('aria-hidden', 'true')
    const badge = document.querySelector('.lp-badge')
    expect(badge).toHaveAttribute('aria-hidden', 'true')
    expect(badge?.querySelector('textPath')?.textContent).toContain('READ')
    expect(document.querySelector('.lp-underline')).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows the real newest published article in the Latest essay card', () => {
    mocks.useArticles.mockReturnValue({
      data: {
        results: [
          apiArticle(9, 'newest-essay', 'The Newest Essay', true),
          apiArticle(8, 'older-essay', 'An Older Essay'),
        ],
      },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage()

    const card = screen.getByRole('link', { name: /Latest essay.*The Newest Essay/i })
    expect(card).toHaveAttribute('href', '/articles/newest-essay')
    expect(card).toHaveTextContent('Culture')
    expect(card.querySelector('img.lp-essay-thumb')).toHaveAttribute('alt', '')
  })

  it('builds the topic strip from real categories and hides it under three', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    mocks.useCategories.mockReturnValue({
      data: [
        { id: 1, name: 'Culture', slug: 'culture', description: '' },
        { id: 2, name: 'Politics', slug: 'politics', description: '' },
      ],
    })
    const { rerender } = renderHomePage()
    expect(document.querySelector('.lp-topics')).toBeNull()

    mocks.useCategories.mockReturnValue({
      data: [
        { id: 1, name: 'Culture', slug: 'culture', description: '' },
        { id: 2, name: 'Politics', slug: 'politics', description: '' },
        { id: 3, name: 'Ideas', slug: 'ideas', description: '' },
      ],
    })
    rerender(
      <MemoryRouter>
        <SiteSettingsContext.Provider value={defaultSiteSettings}>
          <HomePage />
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    const strip = document.querySelector('.lp-topics')
    expect(strip).not.toBeNull()
    expect(strip).toHaveTextContent('Culture')
    expect(strip).toHaveTextContent('Politics')
    expect(strip).toHaveTextContent('Ideas')
  })

  it('shows the community chip and teaser only when the community is enabled', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    const { rerender } = renderHomePage()
    expect(document.querySelector('.lp-chip')).toHaveTextContent('Members-only community')
    expect(document.querySelector('.landing-community')).not.toBeNull()

    rerender(
      <MemoryRouter>
        <SiteSettingsContext.Provider
          value={{ ...defaultSiteSettings, communityEnabled: false }}
        >
          <HomePage />
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    expect(document.querySelector('.lp-chip')).toBeNull()
    expect(document.querySelector('.landing-community')).toBeNull()
  })

  it('hides the Meet the writer band when name or bio is empty and shows it when both are filled', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    const { rerender } = renderHomePage()
    expect(document.querySelector('.lp-writer')).toBeNull()

    rerender(
      <MemoryRouter>
        <SiteSettingsContext.Provider
          value={{ ...defaultSiteSettings, creatorName: 'Amina W.' }}
        >
          <HomePage />
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    expect(document.querySelector('.lp-writer')).toBeNull()

    rerender(
      <MemoryRouter>
        <SiteSettingsContext.Provider
          value={{
            ...defaultSiteSettings,
            creatorName: 'Amina W.',
            creatorBio: 'Writes about power, culture and the lives we share.',
          }}
        >
          <HomePage />
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    const band = document.querySelector('.lp-writer')
    expect(band).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Amina W.' })).toBeInTheDocument()
    expect(band).toHaveTextContent('Writes about power, culture and the lives we share.')
    expect(screen.getByRole('link', { name: 'About the writer' })).toHaveAttribute('href', '/about')
    const portrait = screen.getByAltText('Portrait of Amina W.')
    expect(portrait).toHaveAttribute('src', '/images/owner-studio-cutout.webp')
    expect(portrait).toHaveAttribute('width', '592')
    expect(portrait).toHaveAttribute('height', '1102')
  })

  it('shows no shop or cart content when the shop is disabled', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage(undefined, { ...defaultSiteSettings, shopEnabled: false })
    expect(screen.queryByText('Shop')).toBeNull()
    expect(document.querySelector('a[href="/products"]')).toBeNull()
    expect(document.querySelector('a[href="/cart"]')).toBeNull()
  })
})

describe('Landing hero motion rules', () => {
  const css = readFileSync(resolve(__dirname, 'LandingHero.css'), 'utf8')

  it('turns every animation off for reduced motion, including the marquee', () => {
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/)
    expect(reduced).not.toBeNull()
    expect(reduced?.[0]).toContain('.lp-marquee-track')
    expect(reduced?.[0]).toMatch(/animation:\s*none/)
    expect(reduced?.[0]).toContain('.lp-fade')
    expect(reduced?.[0]).toContain('.lp-badge')
    expect(reduced?.[0]).toContain('.lp-essay-card')
  })

  it('pauses the marquee on hover and focus and uses the brand tokens', () => {
    expect(css).toMatch(/\.lp-marquee:hover \.lp-marquee-track[^{]*\{[^}]*animation-play-state:\s*paused/)
    expect(css).toMatch(/\.lp-marquee:focus-within \.lp-marquee-track/)
    expect(css).toContain('feTurbulence')
    expect(css).toMatch(/text-stroke|text-stroke:/)
    expect(css).toContain('var(--color-accent-text)')
    expect(css).toContain('[data-theme=\'dark\']')
  })
})
