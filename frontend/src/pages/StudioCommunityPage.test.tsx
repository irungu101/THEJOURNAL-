import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { studioApi } from '../features/studio/studioApi'
import StudioCommunityPage from './StudioCommunityPage'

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
        <StudioCommunityPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('StudioCommunityPage', () => {
  it('links comments to the article slug and shows the current comment status', async () => {
    vi.spyOn(studioApi, 'getCommunityComments').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          articleTitle: 'A Story Title',
          articleSlug: 'a-story-slug',
          authorName: 'Reader One',
          content: 'A thoughtful response',
          status: 'PUBLISHED',
          moderatedAt: null,
          moderationNote: '',
          createdAt: '2025-01-15T10:00:00Z',
        },
      ],
    })

    renderPage()

    expect(
      await screen.findByRole('link', { name: 'A Story Title' }),
    ).toHaveAttribute('href', '/articles/a-story-slug')
    expect(screen.getByText(/comment submission is open/i)).toBeInTheDocument()
    expect(screen.queryByText(/not enabled yet/i)).not.toBeInTheDocument()
  })
})
