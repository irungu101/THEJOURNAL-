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
  useCategories: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
  useCategories: mocks.useCategories,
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
    mocks.refetch.mockReset()
    mocks.useCategories.mockReturnValue({ data: [] })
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
    expect(screen.getByText('Essays on power, culture and the lives we share.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Read the journal/i })).toHaveAttribute(
      'href',
      '/articles',
    )
    expect(screen.getByRole('link', { name: 'Become a member' })).toHaveAttribute(
      'href',
      '/membership',
    )
  })

  it('renders the hero with headline, paragraph and two actions', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage()
    const hero = document.querySelector('.ed-home-hero') as HTMLElement
    expect(hero).not.toBeNull()
    expect(hero.querySelector('h1')).toHaveTextContent(
      'Essays on power, culture and the lives we share.',
    )
    expect(hero.querySelector('p')).toHaveTextContent(
      'Thoughtful writing from Kenya and beyond. Read freely, support with a membership, and join a community that talks back.',
    )
    expect(hero.querySelectorAll('a')).toHaveLength(2)
    expect(hero.querySelector('img')).toHaveAttribute(
      'alt',
      'The creator of The Journal',
    )
  })

  it('does not render removed hero decoration', () => {
    mocks.useArticles.mockReturnValue({
      data: {
        results: [apiArticle(9, 'newest-essay', 'The Newest Essay', true)],
      },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    mocks.useCategories.mockReturnValue({
      data: [
        { id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 1 },
      ],
    })
    renderHomePage()
    expect(document.querySelector('.lp-hero')).toBeNull()
    expect(document.querySelector('.lp-arch')).toBeNull()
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

  it('renders the lead story and latest articles from the API', () => {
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

    expect(screen.getByTestId('featured-article')).toHaveTextContent('Lead Story')
    expect(screen.getAllByTestId('article-card')).toHaveLength(4)
    expect(screen.getAllByTestId('article-card')[0]).toHaveTextContent('Second Story')
    expect(screen.getByText('Latest entries')).toBeInTheDocument()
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

  it('renders categories with published articles', () => {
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
        { id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 2 },
        { id: 2, name: 'Empty', slug: 'empty', description: '', article_count: 0 },
      ],
    })

    renderHomePage()

    expect(screen.getByText('Culture')).toBeInTheDocument()
    expect(screen.queryByText('Empty')).not.toBeInTheDocument()
  })

  it('shows the newsletter form', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage()
    expect(document.getElementById('newsletter')).not.toBeNull()
    expect(screen.getByTestId('newsletter-form')).toBeInTheDocument()
  })

  it('shows About when creator details are present', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    const { rerender } = renderHomePage()
    expect(screen.queryByText('About')).toBeNull()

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
    expect(screen.getByText('Amina W.')).toBeInTheDocument()
    expect(screen.getByText('Writes about power, culture and the lives we share.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /About the writer/i })).toHaveAttribute('href', '/about')
  })

  it('shows selected work when settings provide items', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    renderHomePage(undefined, {
      ...defaultSiteSettings,
      selectedWork: [{ title: 'Selected essay', url: 'https://example.com', description: 'A note' }],
    } as PublicSiteSettings)
    expect(screen.getByText('Selected essay')).toBeInTheDocument()
    expect(screen.getByText('A note')).toBeInTheDocument()
  })

  it('uses the chosen featured article, categories and active ordered selected work', () => {
    mocks.useArticles.mockReturnValue({
      data: {
        results: [
          apiArticle(1, 'first-story', 'First Story', true),
          apiArticle(2, 'chosen-story', 'Chosen Story', false),
        ],
      },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    mocks.useCategories.mockReturnValue({
      data: [
        { id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 2 },
        { id: 2, name: 'Ideas', slug: 'ideas', description: '', article_count: 1 },
      ],
    })
    renderHomePage(undefined, {
      ...defaultSiteSettings,
      featuredSlug: 'chosen-story',
      homepageCategories: ['ideas'],
      selectedWork: [
        { title: 'Hidden draft', url: 'https://example.com/hidden', active: false, order: 0 },
        { title: 'Second work', url: 'https://example.com/second', order: 2, active: true },
        { title: 'First work', url: 'https://example.com/first', order: 1, active: true, image_url: '/images/x.jpg' },
      ],
    } as PublicSiteSettings)
    expect(screen.getByTestId('featured-article')).toHaveTextContent('Chosen Story')
    expect(screen.getByTestId('article-card')).toHaveTextContent('First Story')
    expect(screen.getByRole('heading', { name: 'Categories' })).toBeInTheDocument()
    const categoryLinks = screen.getAllByRole('link', { name: /Ideas|Culture/ })
    expect(categoryLinks.some((link) => link.getAttribute('href') === '/articles?category=ideas')).toBe(true)
    expect(screen.queryByText('Culture')).toBeNull()
    expect(screen.queryByText('Hidden draft')).toBeNull()
    const workLinks = screen.getAllByRole('link', { name: /First work|Second work/ })
    expect(workLinks.map((link) => link.textContent)).toEqual(['First work', 'Second work'])
  })

  it('keeps the homepage section order and hides About when the writer block is empty', () => {
    mocks.useArticles.mockReturnValue({
      data: { results: [apiArticle(1, 'story-one', 'Story One', true), apiArticle(2, 'story-two', 'Story Two')] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mocks.refetch,
    })
    mocks.useCategories.mockReturnValue({
      data: [{ id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 2 }],
    })
    renderHomePage(undefined, {
      ...defaultSiteSettings,
      selectedWork: [{ title: 'A work', url: 'https://example.com', order: 0, active: true }],
    } as PublicSiteSettings)
    const sections = Array.from(document.querySelectorAll('.landing-page > section')).map((section) =>
      section.getAttribute('aria-labelledby'),
    )
    expect(sections).toEqual([
      'home-title',
      'featured-heading',
      'latest-heading',
      'categories-heading',
      'selected-work-heading',
      'newsletter-heading',
    ])
    expect(screen.queryByRole('heading', { name: 'About' })).not.toBeInTheDocument()
  })
})
