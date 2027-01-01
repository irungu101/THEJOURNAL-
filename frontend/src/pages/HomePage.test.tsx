import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { articleApi } from '../features/articles/articleApi'
import { membershipApi } from '../features/memberships/membershipApi'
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

vi.mock('../components/common/NewsletterForm', () => ({
  default: () => <div data-testid="newsletter-form" />,
}))

function apiArticle(
  id: number,
  slug: string,
  title: string,
  isFeatured = false,
  category = 'Culture',
  accessType = 'FREE',
) {
  return {
    id,
    slug,
    title,
    subtitle: `Subtitle for ${title}`,
    featured_image_url: `/images/${slug}.jpg`,
    image_caption: `Caption for ${title}`,
    author: { id: 1, email: 'creator@example.com', display_name: 'Creator', role: 'CREATOR' },
    category: { id: 1, name: category, slug: category.toLowerCase(), description: '' },
    tags: [],
    status: 'PUBLISHED',
    access_type: accessType,
    price: accessType === 'ONE_TIME_PURCHASE' ? '300.00' : null,
    currency: 'KES',
    published_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    is_featured: isFeatured,
    reading_time_minutes: 5,
  }
}

function articleQuery(results: ReturnType<typeof apiArticle>[]) {
  return {
    data: { results },
    isPending: false,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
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

const readerAuth = (): AuthContextValue => ({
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

describe('HomePage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mocks.useArticles.mockReset()
    mocks.useCategories.mockReset()
    mocks.refetch.mockReset()
    mocks.useCategories.mockReturnValue({ data: [] })
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([])
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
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
    expect(screen.getByRole('status')).toHaveTextContent('Loading the latest writing')
  })

  it('renders the cover essay from the featured or newest article with caption and credit', () => {
    mocks.useArticles.mockReturnValue(
      articleQuery([
        apiArticle(1, 'lead-story', 'Lead Story', true),
        apiArticle(2, 'second-story', 'Second Story'),
        apiArticle(3, 'third-story', 'Third Story'),
        apiArticle(4, 'fourth-story', 'Fourth Story'),
      ]),
    )
    renderHomePage()
    expect(screen.getByRole('heading', { level: 1, name: 'Lead Story' })).toBeInTheDocument()
    expect(screen.getByText(/The cover essay · Culture/)).toBeInTheDocument()
    expect(screen.getByText('Caption for Lead Story')).toBeInTheDocument()
    expect(screen.getByText('By Creator · 5 min')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read the essay' })).toHaveAttribute(
      'href',
      '/articles/lead-story',
    )
    expect(document.querySelector('.ed-home-hero')).toBeNull()
  })

  it('builds the this week strip from the three newest other stories', () => {
    mocks.useArticles.mockReturnValue(
      articleQuery([
        apiArticle(1, 'lead-story', 'Lead Story', true),
        apiArticle(2, 'second-story', 'Second Story'),
        apiArticle(3, 'third-story', 'Third Story'),
        apiArticle(4, 'fourth-story', 'Fourth Story'),
      ]),
    )
    renderHomePage()
    const strip = screen.getByRole('heading', { name: 'This week' }).closest('section')
    expect(strip).toHaveTextContent('Second Story')
    expect(strip).toHaveTextContent('Third Story')
    expect(strip).toHaveTextContent('Fourth Story')
    expect(strip).not.toHaveTextContent('Lead Story')
  })

  it('renders category sections only when there is data, with an All link', () => {
    mocks.useArticles.mockReturnValue(
      articleQuery([
        apiArticle(1, 'lead-story', 'Lead Story', true, 'Culture'),
        apiArticle(2, 'culture-two', 'Culture Two', false, 'Culture'),
        apiArticle(3, 'ideas-one', 'Ideas One', false, 'Ideas'),
      ]),
    )
    mocks.useCategories.mockReturnValue({
      data: [
        { id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 2 },
        { id: 2, name: 'Ideas', slug: 'ideas', description: '', article_count: 1 },
        { id: 3, name: 'Empty', slug: 'empty', description: '', article_count: 0 },
      ],
    })
    renderHomePage()
    expect(screen.getByRole('heading', { name: 'Culture' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All Culture' })).toHaveAttribute(
      'href',
      '/articles?category=culture',
    )
    expect(screen.getByRole('heading', { name: 'Ideas' })).toBeInTheDocument()
    expect(screen.queryByText('Empty')).toBeNull()
  })

  it('renders a pull quote only from a public quote block of the lead essay', async () => {
    const getArticle = vi.spyOn(articleApi, 'getArticleBySlug').mockResolvedValue({
      id: 1,
      slug: 'lead-story',
      title: 'Lead Story',
      access_type: 'FREE',
      has_full_content_access: true,
      content: [
        { type: 'paragraph', text: 'Opening' },
        { type: 'quote', text: 'A real line from the essay.' },
      ],
    } as never)
    mocks.useArticles.mockReturnValue(articleQuery([apiArticle(1, 'lead-story', 'Lead Story', true)]))
    renderHomePage()
    expect(await screen.findByText(/A real line from the essay/)).toBeInTheDocument()
    expect(screen.getByText('From Lead Story')).toBeInTheDocument()
    expect(getArticle).toHaveBeenCalledWith('lead-story')
  })

  it('never shows a paywalled cover as the pull quote', async () => {
    const getArticle = vi.spyOn(articleApi, 'getArticleBySlug').mockResolvedValue({
      id: 1,
      slug: 'paid-story',
      title: 'Paid Story',
      access_type: 'MEMBERS_ONLY',
      has_full_content_access: false,
      content: [{ type: 'quote', text: 'Secret paid text.' }],
    } as never)
    mocks.useArticles.mockReturnValue(
      articleQuery([apiArticle(1, 'paid-story', 'Paid Story', true, 'Culture', 'MEMBERS_ONLY')]),
    )
    renderHomePage()
    await waitFor(() => expect(getArticle).not.toHaveBeenCalled())
    expect(screen.queryByText(/Secret paid text/)).toBeNull()
  })

  it('shows the feature row and the ideas and reflections list', () => {
    mocks.useArticles.mockReturnValue(
      articleQuery([
        apiArticle(1, 'one', 'One', true),
        apiArticle(2, 'two', 'Two'),
        apiArticle(3, 'three', 'Three'),
        apiArticle(4, 'four', 'Four'),
        apiArticle(5, 'five', 'Five'),
        apiArticle(6, 'six', 'Six'),
      ]),
    )
    renderHomePage()
    expect(screen.getByRole('heading', { name: 'Ideas and reflections' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read in 5 min' })).toBeInTheDocument()
  })

  it('shows the membership band with the real cheapest active plan price', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([
      {
        id: 1,
        name: 'Monthly',
        slug: 'monthly',
        description: '',
        price: '800.00',
        currency: 'KES',
        billingInterval: 'MONTHLY',
        benefits: [],
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 2,
        name: 'Yearly',
        slug: 'yearly',
        description: '',
        price: '8000.00',
        currency: 'KES',
        billingInterval: 'ANNUAL',
        benefits: [],
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ])
    mocks.useArticles.mockReturnValue(articleQuery([]))
    renderHomePage()
    expect(
      await screen.findByText(/From KES 800 a month/),
    ).toBeInTheDocument()
    expect(screen.getByText(/≈ USD/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Become a member' })).toHaveAttribute(
      'href',
      '/membership',
    )
  })

  it('hides the membership band for active members', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{ id: 1, isCurrentlyActive: true, periodEnd: '2027-12-01T00:00:00Z' }],
    } as never)
    mocks.useArticles.mockReturnValue(articleQuery([]))
    renderHomePage(readerAuth())
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /Written independently/ })).toBeNull(),
    )
    expect(screen.getByRole('link', { name: 'Open the community' })).toHaveAttribute(
      'href',
      '/community',
    )
  })

  it('does not render removed hero decoration and shows the newsletter form', () => {
    mocks.useArticles.mockReturnValue(articleQuery([]))
    renderHomePage()
    expect(document.querySelector('.lp-hero')).toBeNull()
    expect(document.querySelector('.lp-arch')).toBeNull()
    expect(document.querySelector('.ed-home-hero')).toBeNull()
    expect(document.getElementById('newsletter')).not.toBeNull()
    expect(screen.getByTestId('newsletter-form')).toBeInTheDocument()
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
    mocks.useArticles.mockReturnValue(articleQuery([]))
    renderHomePage()
    expect(screen.getByText(/No stories have been published yet/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('uses the chosen featured article and selected categories', () => {
    mocks.useArticles.mockReturnValue(
      articleQuery([
        apiArticle(1, 'first-story', 'First Story', true, 'Culture'),
        apiArticle(2, 'chosen-story', 'Chosen Story', false, 'Ideas'),
      ]),
    )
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
    })
    expect(screen.getByRole('heading', { level: 1, name: 'Chosen Story' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Culture' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Ideas' })).toBeInTheDocument()
  })

  it('shows About when creator details are present and hides them when empty', () => {
    mocks.useArticles.mockReturnValue(articleQuery([]))
    const { rerender } = renderHomePage()
    expect(screen.getByRole('heading', { name: 'About The Journal' })).toBeInTheDocument()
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
    expect(screen.getByRole('link', { name: 'About the editor' })).toHaveAttribute('href', '/about')
  })

  it('shows selected work in the order set by settings', () => {
    mocks.useArticles.mockReturnValue(articleQuery([]))
    renderHomePage(undefined, {
      ...defaultSiteSettings,
      selectedWork: [
        { title: 'Hidden draft', url: 'https://example.com/hidden', active: false, order: 0 },
        { title: 'Second work', url: 'https://example.com/second', order: 2, active: true },
        { title: 'First work', url: 'https://example.com/first', order: 1, active: true },
      ],
    } as PublicSiteSettings)
    expect(screen.queryByText('Hidden draft')).toBeNull()
    const links = screen.getAllByRole('link', { name: /First work|Second work/ })
    expect(links.map((link) => link.textContent)).toEqual(['First work', 'Second work'])
  })

  it('keeps the homepage section order', () => {
    mocks.useArticles.mockReturnValue(
      articleQuery([
        apiArticle(1, 'story-one', 'Story One', true, 'Culture'),
        apiArticle(2, 'story-two', 'Story Two'),
        apiArticle(3, 'story-three', 'Story Three'),
        apiArticle(4, 'story-four', 'Story Four'),
        apiArticle(5, 'story-five', 'Story Five'),
      ]),
    )
    mocks.useCategories.mockReturnValue({
      data: [{ id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 2 }],
    })
    renderHomePage(undefined, {
      ...defaultSiteSettings,
      selectedWork: [{ title: 'A work', url: 'https://example.com', order: 0, active: true }],
    })
    const headings = Array.from(document.querySelectorAll('.landing-page > section')).map(
      (section) => section.getAttribute('aria-labelledby') || section.getAttribute('aria-label') || '',
    )
    const ids = headings.map((value) => value.split(' ')[0])
    expect(ids.indexOf('featured-heading')).toBeLessThan(ids.indexOf('this-week-heading'))
    expect(ids.indexOf('this-week-heading')).toBeLessThan(ids.indexOf('category-culture-heading'))
    expect(ids.indexOf('category-culture-heading')).toBeLessThan(ids.indexOf('Feature'))
    expect(ids.indexOf('Feature')).toBeLessThan(ids.indexOf('membership-heading'))
    expect(ids.indexOf('membership-heading')).toBeLessThan(ids.indexOf('about-heading'))
    expect(ids.indexOf('about-heading')).toBeLessThan(ids.indexOf('newsletter-heading'))
    expect(ids.indexOf('newsletter-heading')).toBeLessThan(ids.indexOf('selected-work-heading'))
  })
})
