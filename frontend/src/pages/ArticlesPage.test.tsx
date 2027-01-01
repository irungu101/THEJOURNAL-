import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderAccessContext } from '../features/articles/ReaderAccessContext'
import ArticlesPage from './ArticlesPage'

const mocks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  useCategories: vi.fn(),
  prefetch: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
  useCategories: mocks.useCategories,
  usePrefetchArticle: () => mocks.prefetch,
}))

function apiArticle(id: number, slug: string, title: string, isFeatured = false) {
  return {
    id,
    slug,
    title,
    subtitle: `Subtitle for ${title}`,
    featured_image_url: `/images/${slug}.jpg`,
    image_caption: `Caption for ${title}`,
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

function mockList(results: ReturnType<typeof apiArticle>[]) {
  mocks.useArticles.mockReturnValue({
    data: { count: results.length, results, next: null, previous: null },
    isPending: false,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  })
}

function renderPage() {
  return render(
    <ReaderAccessContext.Provider value={{ hasActivePass: false, unlockedSlugs: new Set() }}>
      <MemoryRouter initialEntries={['/articles']}>
        <ArticlesPage />
      </MemoryRouter>
    </ReaderAccessContext.Provider>,
  )
}

describe('ArticlesPage (Stories)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mocks.useArticles.mockReset()
    mocks.useCategories.mockReturnValue({ data: [{ id: 1, name: 'Culture', slug: 'culture' }] })
  })

  it('builds the full-bleed hero and dated thumbnail rail from real data', () => {
    mockList([
      apiArticle(1, 'featured-story', 'Featured Story', true),
      apiArticle(2, 'second-story', 'Second Story'),
      apiArticle(3, 'third-story', 'Third Story'),
    ])
    renderPage()
    const hero = screen.getByRole('region', { name: 'Featured story' })
    expect(hero).toHaveTextContent('Featured Story')
    expect(screen.getByRole('link', { name: 'Read' })).toHaveAttribute(
      'href',
      '/articles/featured-story',
    )
    const rail = screen.getByRole('region', { name: 'Latest stories' })
    expect(rail).toHaveTextContent('Featured Story')
    expect(rail).toHaveTextContent('Second Story')
    expect(rail).toHaveTextContent('Third Story')
    expect(screen.getByRole('heading', { level: 1, name: 'Stories' })).toBeInTheDocument()
  })

  it('offers keyboard-operable rail arrows', () => {
    mockList([apiArticle(1, 'one', 'One'), apiArticle(2, 'two', 'Two')])
    const scrollBy = vi.fn()
    Element.prototype.scrollBy = scrollBy
    renderPage()
    const right = screen.getByRole('button', { name: 'Scroll latest stories right' })
    const left = screen.getByRole('button', { name: 'Scroll latest stories left' })
    expect(right.tagName).toBe('BUTTON')
    fireEvent.click(right)
    fireEvent.click(left)
    expect(scrollBy).toHaveBeenCalledTimes(2)
    const railLinks = screen.getByRole('region', { name: 'Latest stories' }).querySelectorAll('a')
    expect(railLinks.length).toBeGreaterThan(0)
    railLinks.forEach((link) => expect(link).toHaveAttribute('href'))
  })

  it('shows the empty state when no stories match', () => {
    mocks.useArticles.mockReturnValue({
      data: { count: 0, results: [], next: null, previous: null },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    })
    renderPage()
    expect(screen.getByText('No stories found just yet.')).toBeInTheDocument()
  })

  it('shows the error state with retry', () => {
    const refetch = vi.fn()
    mocks.useArticles.mockReturnValue({
      data: undefined,
      isPending: false,
      isLoading: false,
      isError: true,
      error: new Error('The service is unavailable.'),
      isFetching: false,
      refetch,
    })
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load stories.')
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(refetch).toHaveBeenCalled()
  })
})
