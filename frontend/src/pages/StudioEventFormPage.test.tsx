import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  salesStartAt: null,
  salesEndAt: null,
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

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pickNairobi(
  label: string,
  target: { year: number; month: number; day: number; hour: number; minute: number },
) {
  fireEvent.click(screen.getByLabelText(label))
  const dialog = screen.getByRole('dialog', { name: label })
  for (let step = 0; step < 30; step += 1) {
    const header = dialog.querySelector('.dtp-month-bar strong')?.textContent ?? ''
    const [monthName, yearText] = header.split(' ')
    const currentIndex = MONTH_NAMES.indexOf(monthName)
    const currentMonths = Number(yearText) * 12 + currentIndex
    const targetMonths = target.year * 12 + (target.month - 1)
    if (currentMonths >= targetMonths) break
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next month' }))
  }
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: `${target.day} ${MONTH_NAMES[target.month - 1]} ${target.year}`,
    }),
  )
  fireEvent.change(within(dialog).getByLabelText('Hour (24-hour clock)'), {
    target: { value: String(target.hour) },
  })
  fireEvent.change(within(dialog).getByLabelText('Minute'), {
    target: { value: String(target.minute) },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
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

    expect(screen.getByLabelText(/^Sales open/)).toBeDisabled()
    expect(screen.getByText('Set the event start first')).toBeInTheDocument()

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
    pickNairobi('Start date and time', { year: 2027, month: 3, day: 10, hour: 20, minute: 0 })
    fireEvent.change(screen.getByLabelText(/^Duration/), {
      target: { value: 'custom' },
    })
    fireEvent.click(screen.getByLabelText('End date and time'))
    const endDialog = screen.getByRole('dialog', { name: 'End date and time' })
    fireEvent.change(within(endDialog).getByLabelText('Hour (24-hour clock)'), {
      target: { value: '18' },
    })
    fireEvent.click(within(endDialog).getByRole('button', { name: 'OK' }))
    expect(screen.getByText('Choose a date and time after the start.')).toBeInTheDocument()
    fireEvent.click(within(endDialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('computes the end from the duration preset and sends an explicit end', async () => {
    const createEvent = vi.spyOn(eventApi, 'createEvent').mockResolvedValue({
      ...draftEvent,
      id: 12,
      title: 'A launch evening',
    })
    renderForm('/studio/events/new')

    fireEvent.change(screen.getByLabelText(/^Title/), {
      target: { value: 'A launch evening' },
    })
    fireEvent.change(screen.getByLabelText(/^Venue/), {
      target: { value: 'The Hall' },
    })
    pickNairobi('Start date and time', { year: 2027, month: 3, day: 10, hour: 18, minute: 0 })
    fireEvent.change(screen.getByLabelText(/^Duration/), {
      target: { value: '120' },
    })
    expect(screen.getByText(/Starts Wed 10 Mar 2027, 18:00 · Ends 20:00 \(2 hours\)/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    await waitFor(() => expect(createEvent).toHaveBeenCalledOnce())
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'A launch evening',
        venue: 'The Hall',
        startAt: '2027-03-10T15:00:00.000Z',
        endAt: '2027-03-10T17:00:00.000Z',
        salesStartAt: null,
        salesEndAt: '2027-03-10T17:00:00.000Z',
        status: 'DRAFT',
      }),
    )
  })

  it('recalculates sales summary and validates custom sales close times', async () => {
    const createEvent = vi.spyOn(eventApi, 'createEvent')
    renderForm('/studio/events/new')

    fireEvent.change(screen.getByLabelText(/^Title/), {
      target: { value: 'A launch evening' },
    })
    fireEvent.change(screen.getByLabelText(/^Venue/), {
      target: { value: 'The Hall' },
    })
    pickNairobi('Start date and time', { year: 2027, month: 3, day: 10, hour: 18, minute: 0 })
    fireEvent.change(screen.getByLabelText(/^Sales close/), {
      target: { value: '1h' },
    })
    expect(screen.getByText(/Tickets on sale from now until/)).toHaveTextContent(
      /1 hour before it starts/,
    )

    fireEvent.change(screen.getByLabelText(/^Sales close/), {
      target: { value: 'custom' },
    })
    pickNairobi('Sales close date and time', { year: 2027, month: 3, day: 9, hour: 10, minute: 30 })
    fireEvent.change(screen.getByLabelText(/^Sales open/), {
      target: { value: 'custom' },
    })
    pickNairobi('Sales open date and time', { year: 2027, month: 3, day: 9, hour: 11, minute: 0 })
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))
    expect(
      screen.getByText('Ticket sales must close after they open.'),
    ).toBeInTheDocument()
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('keeps the publish bar last in the form and disables publish without tickets', async () => {
    vi.spyOn(eventApi, 'getCreatorEvent').mockResolvedValue(draftEvent)
    vi.spyOn(eventApi, 'getTicketTypes').mockResolvedValue([])
    const { container } = renderForm('/studio/events/7/edit')
    await screen.findByDisplayValue('Existing event')
    expect(
      await screen.findByText('Add your first ticket type (free tickets are allowed)'),
    ).toBeInTheDocument()

    const form = container.querySelector('form.studio-event-form')
    expect(form).not.toBeNull()
    const lastChild = form?.lastElementChild as HTMLElement
    expect(lastChild.className).toContain('studio-event-publish-bar')
    expect(
      screen.getByRole('button', { name: /publish event/i }),
    ).toBeDisabled()
    expect(screen.getByText('Add at least one ticket type.')).toBeInTheDocument()
    const ticketSection = container.querySelector('.studio-ticket-section')
    expect(ticketSection).not.toBeNull()
    expect(
      ticketSection!.compareDocumentPosition(lastChild) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('loads an existing event, edits it, and publishes it with tickets', async () => {
    vi.spyOn(eventApi, 'getCreatorEvent').mockResolvedValue(draftEvent)
    vi.spyOn(eventApi, 'getTicketTypes').mockResolvedValue([standardTicket])
    const updateEvent = vi
      .spyOn(eventApi, 'updateEvent')
      .mockResolvedValue({ ...draftEvent, status: 'PUBLISHED' })

    renderForm('/studio/events/7/edit')

    expect(await screen.findByDisplayValue('Existing event')).toBeInTheDocument()
    expect(await screen.findByText('Standard')).toBeInTheDocument()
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

    fireEvent.click(screen.getByRole('button', { name: /add ticket type/i }))
    expect(screen.queryByLabelText(/^Sales start/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /add ticket type/i }))
    expect(screen.getByText('Enter a ticket name.')).toBeInTheDocument()
    expect(screen.getByText('Enter a price of zero or more.')).toBeInTheDocument()
    expect(createTicketType).not.toHaveBeenCalled()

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
    expect(createTicketType).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        name: 'VIP',
        description: '',
        price: '25.00',
        currency: 'KES',
        quantityAvailable: 15,
        isActive: true,
      }),
    )
    expect(createTicketType.mock.calls[0]?.[1]).not.toHaveProperty(
      'salesStartAt',
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Deactivate Standard' }),
    )
    await waitFor(() => {
      expect(updateTicketType).toHaveBeenCalledWith(7, 5, { isActive: false })
    })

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
  })
})
