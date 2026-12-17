import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../features/auth/apiClient'
import { eventApi } from '../features/events/eventApi'
import type { CreatorEvent } from '../features/events/eventTypes'
import StudioEventsPage from './StudioEventsPage'

const draftEvent: CreatorEvent = {
  id: 3,
  title: 'An evening of essays',
  slug: 'an-evening-of-essays',
  description: 'A reading and conversation.',
  coverImageUrl: '',
  venue: 'The Hall',
  location: 'Lagos',
  deliveryMode: 'IN_PERSON',
  startAt: '2027-02-10T18:00:00Z',
  endAt: '2027-02-10T20:00:00Z',
  timezone: 'UTC',
  status: 'DRAFT',
  publishedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ticketTypes: [
    {
      id: 1,
      name: 'Standard',
      description: '',
      price: '10.00',
      currency: 'USD',
      quantityAvailable: 50,
      salesStartAt: null,
      salesEndAt: null,
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ],
}

function renderEventsPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/studio/events']}>
        <StudioEventsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('StudioEventsPage', () => {
  it('shows loading then renders events and filters by status and search', async () => {
    const getCreatorEvents = vi
      .spyOn(eventApi, 'getCreatorEvents')
      .mockResolvedValue({
        count: 1,
        next: null,
        previous: null,
        results: [draftEvent],
      })

    renderEventsPage()
    expect(screen.getByText('Loading publication events…')).toBeInTheDocument()

    expect(
      await screen.findByRole('heading', { name: 'An evening of essays' }),
    ).toBeInTheDocument()
    expect(screen.getByText('The Hall, Lagos')).toBeInTheDocument()
    expect(screen.getByText('1 ticket type')).toBeInTheDocument()
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'PUBLISHED' },
    })
    await waitFor(() => {
      expect(getCreatorEvents).toHaveBeenLastCalledWith({
        search: undefined,
        status: 'PUBLISHED',
        page: 1,
        pageSize: 12,
      })
    })

    fireEvent.change(screen.getByPlaceholderText('Search events'), {
      target: { value: 'essays' },
    })
    await waitFor(() => {
      expect(getCreatorEvents).toHaveBeenLastCalledWith({
        search: 'essays',
        status: 'PUBLISHED',
        page: 1,
        pageSize: 12,
      })
    })
  })

  it('shows an empty state and an error state with retry', async () => {
    vi.spyOn(eventApi, 'getCreatorEvents').mockResolvedValueOnce({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    const { unmount } = renderEventsPage()
    expect(await screen.findByText('No events yet.')).toBeInTheDocument()
    expect(
              screen.getByRole('link', { name: /Create an event/i }),
    ).toHaveAttribute('href', '/studio/events/new')
    unmount()

    const getCreatorEvents = vi
      .spyOn(eventApi, 'getCreatorEvents')
      .mockRejectedValueOnce(new ApiError('Events service error.', 503))
    renderEventsPage()
    expect(await screen.findByText('Events are unavailable.')).toBeInTheDocument()
    expect(screen.getByText('Events service error.')).toBeInTheDocument()
    getCreatorEvents.mockResolvedValueOnce({
      count: 1,
      next: null,
      previous: null,
      results: [draftEvent],
    })
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(
      await screen.findByRole('heading', { name: 'An evening of essays' }),
    ).toBeInTheDocument()
  })

  it('publishes a draft event and unpublishes or archives a published event', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    const getCreatorEvents = vi
      .spyOn(eventApi, 'getCreatorEvents')
      .mockResolvedValue({
        count: 1,
        next: null,
        previous: null,
        results: [draftEvent],
      })
    const updateEvent = vi
      .spyOn(eventApi, 'updateEvent')
      .mockResolvedValue({ ...draftEvent, status: 'PUBLISHED' })

    const { unmount } = renderEventsPage()
    await screen.findByRole('heading', { name: 'An evening of essays' })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(3, { status: 'PUBLISHED' })
    })
    unmount()

    const publishedEvent: CreatorEvent = {
      ...draftEvent,
      status: 'PUBLISHED',
      publishedAt: '2026-12-02T00:00:00Z',
    }
    getCreatorEvents.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [publishedEvent],
    })
    updateEvent.mockReset()
    updateEvent
      .mockResolvedValueOnce({ ...publishedEvent, status: 'DRAFT' })
      .mockResolvedValueOnce({ ...publishedEvent, status: 'ARCHIVED' })
    renderEventsPage()
    await screen.findByRole('heading', { name: 'An evening of essays' })

    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }))
    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(3, { status: 'DRAFT' })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(3, { status: 'ARCHIVED' })
    })
  })

  it('shows an action error when a status change fails', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    vi.spyOn(eventApi, 'getCreatorEvents').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{ ...draftEvent, status: 'PUBLISHED' }],
    })
    vi.spyOn(eventApi, 'updateEvent').mockRejectedValue(
      new ApiError('The event could not be updated.', 503),
    )
    renderEventsPage()
    await screen.findByRole('heading', { name: 'An evening of essays' })
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
    expect(
      await screen.findByText('The event could not be updated.'),
    ).toBeInTheDocument()
  })
})
