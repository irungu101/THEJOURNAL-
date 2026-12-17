import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as studioApiModule from '../features/studio/studioApi'
import StudioNewsletterPage from './StudioNewsletterPage'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderNewsletterPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudioNewsletterPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('StudioNewsletterPage', () => {
  it('sends a saved draft once and displays provider acceptance counts', async () => {
    const draft = {
      id: 4,
      title: 'Weekly note',
      subject: 'A publication update',
      preheader: '',
      bodyText: 'A thoughtful update.',
      status: 'DRAFT' as const,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    }
    vi.spyOn(studioApiModule.studioApi, 'getNewsletterDrafts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [draft],
    })
    vi.spyOn(studioApiModule.studioApi, 'getNewsletterSubscribers').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 2,
        email: 'reader@example.test',
        status: 'ACTIVE',
        requestedAt: '2025-01-01T00:00:00Z',
        confirmedAt: '2025-01-01T00:00:00Z',
        unsubscribedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
      }],
    })
    vi.spyOn(studioApiModule.studioApi, 'getNewsletterCampaigns').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    const sendDraft = vi.spyOn(studioApiModule.studioApi, 'sendNewsletterDraft')
      .mockResolvedValue({
        id: 8,
        draft: draft.id,
        draftTitle: draft.title,
        status: 'SENT',
        recipientCount: 1,
        acceptedCount: 1,
        failedCount: 0,
        createdAt: '2025-01-01T00:00:00Z',
        completedAt: '2025-01-01T00:00:00Z',
      })
    vi.stubGlobal('confirm', vi.fn(() => true))
    renderNewsletterPage()

    fireEvent.click(await screen.findByRole('button', {
      name: 'Send Weekly note to confirmed subscribers',
    }))

    expect(await screen.findByText(/1 accepted by the email provider, 0 failed/))
      .toBeInTheDocument()
    expect(sendDraft).toHaveBeenCalledWith(4)
    await waitFor(() => {
      expect(screen.getByText('Campaigns')).toBeInTheDocument()
    })
  })
})
