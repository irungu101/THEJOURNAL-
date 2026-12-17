import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StudioArticlesPage from './StudioArticlesPage'

const mocks = vi.hoisted(() => ({
  updateArticle: vi.fn(),
  deleteArticle: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useCategories: () => ({ data: [], isError: false, refetch: vi.fn() }),
  useCreatorArticles: () => ({
    data: {
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 5,
          slug: 'published-story',
          title: 'Published Story',
          subtitle: 'Subtitle',
          category: { id: 1, name: 'Category', slug: 'category', description: '' },
          tags: [],
          status: 'PUBLISHED',
          accessType: 'FREE',
          price: null,
          currency: 'USD',
          publishedAt: '2025-01-15T10:00:00Z',
          scheduledAt: null,
          updatedAt: '2025-01-15T10:00:00Z',
          isFeatured: false,
          readingTimeMinutes: 1,
        },
      ],
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useUpdateArticle: () => ({
    mutateAsync: mocks.updateArticle,
    isPending: false,
  }),
  useDeleteArticle: () => ({
    mutateAsync: mocks.deleteArticle,
    isPending: false,
  }),
}))

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudioArticlesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mocks.updateArticle.mockReset()
  mocks.deleteArticle.mockReset()
  mocks.updateArticle.mockResolvedValue({})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('StudioArticlesPage', () => {
  it('previews any saved article and unpublishes a published article', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()

    expect(
      screen.getByRole('link', { name: 'Preview Published Story' }),
    ).toHaveAttribute('href', '/articles/published-story')

    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }))

    await waitFor(() => {
      expect(mocks.updateArticle).toHaveBeenCalledWith({
        id: 5,
        payload: { status: 'DRAFT' },
      })
    })
  })
})
