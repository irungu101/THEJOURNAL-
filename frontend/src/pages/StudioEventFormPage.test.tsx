import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../features/auth/apiClient'
import { eventApi } from '../features/events/eventApi'
import type { CreatorEvent, EventTicketType } from '../features/events/eventTypes'
import StudioEventFormPage from './StudioEventFormPage'

const draftEvent: CreatorEvent = {
  id: 7,
  title: 'Existing event',
  slug: 'existing-event',
  description: 'Original details',
  coverImageUrl: '',
  venue: 'The Hall',
  location: 'Lagos',
  deliveryMode: 'IN_PERSON',
  startAt: '2027-01-10T18:00:00Z',
  endAt: '2027-01-10T20:00:00Z',
  timezone: 'UTC',
  status: 'DRAFT',
  publishedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ticketTypes: [],
}

const standardTicket: EventTicketType = {
  id: 5,
  name: 'Standard',
  description: 'General seating',
  price: '10.00',
  currency: 'USD',
  quantityAvailable: 20,
  salesStartAt: null,
  salesEndAt: null,
  isActive: true,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}

function renderForm(entry: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/studio/events/new" element={<StudioEventFormPage />} />
          <Route
            path="/studio/events/:id/edit"
            element={<StudioEventFormPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('StudioEventFormPage', () => {
  it('validates required fields and date order before creating an event', async () => {
    const createEvent = vi.spyOn(eventApi, 'createEvent')
    renderForm('/studio/events/new')

    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    expect(screen.getByText('Enter an event title.')).toBeInTheDocument()
    expect(
      screen.getByText('Choose a start date and time.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Check these fields before saving:')).toBeInTheDocument()
    expect(createEvent).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/^Title/), {
      target: { value: 'A launch evening' },
    })
    fireEvent.change(screen.getByLabelText(/^Start date and time/), {
      target: { value: '2027-03-10T20:00' },
    })
    fireEvent.change(screen.getByLabelText(/^End date and time/), {
      target: { value: '2027-03-10T18:00' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    expect(screen.getByText('The end must be after the start.')).toBeInTheDocument()
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('creates a draft event with the entered details and cover image', async () => {
    const createEvent = vi.spyOn(eventApi, 'createEvent').mockResolvedValue({
      ...draftEvent,
      id: 12,
      title: 'A launch evening',
    })
    renderForm('/studio/events/new')

    fireEvent.change(screen.getByLabelText(/^Title/), {
      target: { value: 'A launch evening' },
    })
    fireEvent.change(screen.getByLabelText(/^Description/), {
      target: { value: 'Readings and discussion.' },
    })
    fireEvent.change(screen.getByLabelText(/^Venue/), {
      target: { value: 'The Hall' },
    })
    fireEvent.change(screen.getByLabelText(/^Location/), {
      target: { value: 'Lagos' },
    })
    fireEvent.change(screen.getByLabelText(/^Start date and time/), {
      target: { value: '2027-03-10T18:00' },
    })
    fireEvent.change(screen.getByLabelText(/^End date and time/), {
      target: { value: '2027-03-10T20:00' },
    })
    fireEvent.change(
      screen.getByLabelText(/^Choose an image from the editorial library/),
      { target: { value: '/images/editorial/photos/hero-640.jpg' } },
    )

    expect(screen.getByRole('heading', { name: 'A launch evening' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    await waitFor(() => expect(createEvent).toHaveBeenCalledOnce())
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'A launch evening',
        description: 'Readings and discussion.',
        venue: 'The Hall',
        location: 'Lagos',
        deliveryMode: 'IN_PERSON',
        timezone: 'UTC',
        coverImageUrl: '/images/editorial/photos/hero-640.jpg',
        status: 'DRAFT',
      }),
    )
  })

  it('loads an existing event, edits it, and publishes it', async () => {
    vi.spyOn(eventApi, 'getCreatorEvent').mockResolvedValue(draftEvent)
    vi.spyOn(eventApi, 'getTicketTypes').mockResolvedValue([])
    const updateEvent = vi
      .spyOn(eventApi, 'updateEvent')
      .mockResolvedValue({ ...draftEvent, status: 'PUBLISHED' })

    renderForm('/studio/events/7/edit')

    expect(await screen.findByDisplayValue('Existing event')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^Title/), {
      target: { value: 'Renamed event' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(
        7,
        expect.objectContaining({
          title: 'Renamed event',
          status: 'DRAFT',
        }),
      )
    })

    fireEvent.click(screen.getByRole('button', { name: /publish event/i }))
    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(7, { status: 'PUBLISHED' })
    })
    expect(await screen.findByText('Event published.')).toBeInTheDocument()
  })

  it('unpublishes and archives a published event', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    vi.spyOn(eventApi, 'getCreatorEvent').mockResolvedValue({
      ...draftEvent,
      status: 'PUBLISHED',
      publishedAt: '2026-12-02T00:00:00Z',
    })
    vi.spyOn(eventApi, 'getTicketTypes').mockResolvedValue([])
    const updateEvent = vi.spyOn(eventApi, 'updateEvent').mockResolvedValue({
      ...draftEvent,
      status: 'DRAFT',
    })

    renderForm('/studio/events/7/edit')
    await screen.findByDisplayValue('Existing event')

    fireEvent.click(screen.getByRole('button', { name: /unpublish event/i }))
    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(7, { status: 'DRAFT' })
    })

    fireEvent.click(screen.getByRole('button', { name: /archive event/i }))
    await waitFor(() => {
      expect(updateEvent).toHaveBeenCalledWith(7, { status: 'ARCHIVED' })
    })
  })

  it('manages ticket types: lists, validates, creates, deactivates and edits', async () => {
    vi.spyOn(eventApi, 'getCreatorEvent').mockResolvedValue(draftEvent)
    vi.spyOn(eventApi, 'getTicketTypes').mockResolvedValue([standardTicket])
    const createTicketType = vi
      .spyOn(eventApi, 'createTicketType')
      .mockResolvedValue({
        ...standardTicket,
        id: 9,
        name: 'VIP',
        price: '25.00',
      })
    const updateTicketType = vi
      .spyOn(eventApi, 'updateTicketType')
      .mockResolvedValue({ ...standardTicket, isActive: false })

    renderForm('/studio/events/7/edit')
    expect(await screen.findByText('Standard')).toBeInTheDocument()

    // Validation errors for an empty ticket form.
    fireEvent.click(screen.getByRole('button', { name: /add ticket type/i }))
    expect(screen.getByText('Enter a ticket name.')).toBeInTheDocument()
    expect(screen.getByText('Enter a price of zero or more.')).toBeInTheDocument()
    expect(createTicketType).not.toHaveBeenCalled()

    // Valid new ticket.
    fireEvent.change(screen.getByLabelText(/^Ticket name/), {
      target: { value: 'VIP' },
    })
    fireEvent.change(screen.getByLabelText(/^Price/), {
      target: { value: '25.00' },
    })
    fireEvent.change(screen.getByLabelText(/^Available quantity/), {
      target: { value: '15' },
    })
    fireEvent.click(screen.getByRole('button', { name: /add ticket type/i }))

    await waitFor(() => expect(createTicketType).toHaveBeenCalledOnce())
    expect(createTicketType).toHaveBeenCalledWith(7, {
      name: 'VIP',
      description: '',
      price: '25.00',
      currency: 'KES',
      quantityAvailable: 15,
      salesStartAt: null,
      salesEndAt: null,
      isActive: true,
    })

    // Deactivate an existing ticket.
    fireEvent.click(
      screen.getByRole('button', { name: 'Deactivate Standard' }),
    )
    await waitFor(() => {
      expect(updateTicketType).toHaveBeenCalledWith(7, 5, { isActive: false })
    })

    // Edit an existing ticket.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Standard' }))
    fireEvent.change(screen.getByLabelText(/^Ticket name/), {
      target: { value: 'Standard plus' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save ticket type/i }))
    await waitFor(() => {
      expect(updateTicketType).toHaveBeenCalledWith(
        7,
        5,
        expect.objectContaining({ name: 'Standard plus' }),
      )
    })
  })

  it('shows loading and error states for the event and ticket types', async () => {
    vi.spyOn(eventApi, 'getCreatorEvent').mockRejectedValue(
      new ApiError('Event not found.', 404),
    )
    const { unmount } = renderForm('/studio/events/7/edit')
    expect(await screen.findByText('Unable to load this event.')).toBeInTheDocument()
    expect(screen.getByText('Event not found.')).toBeInTheDocument()
    unmount()

    vi.spyOn(eventApi, 'getCreatorEvent').mockResolvedValue(draftEvent)
    vi.spyOn(eventApi, 'getTicketTypes').mockRejectedValue(
      new ApiError('Tickets unavailable.', 503),
    )
    renderForm('/studio/events/7/edit')
    await screen.findByDisplayValue('Existing event')
    expect(
      await screen.findByText('Ticket types could not be loaded.'),
    ).toBeInTheDocument()

    vi.spyOn(eventApi, 'getTicketTypes').mockResolvedValue([])
    const { unmount: unmountEmpty } = renderForm('/studio/events/7/edit')
    expect(await screen.findByText('No ticket types yet.')).toBeInTheDocument()
    unmountEmpty()
  })
})
