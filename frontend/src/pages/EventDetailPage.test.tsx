import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eventApi } from '../features/events/eventApi'
import type { PublicEventDetail } from '../features/events/eventTypes'
import EventDetailPage from './EventDetailPage'

vi.mock('../features/auth/useAuth', () => ({
  useAuth: () => ({
    user: {
      id: 1,
      email: 'reader@example.com',
      displayName: 'Reader One',
      role: 'READER',
    },
  }),
}))

const baseEvent: PublicEventDetail = {
  id: 1,
  title: 'An evening reading',
  slug: 'an-evening-reading',
  description: 'A reading.',
  coverImageUrl: '',
  venue: 'The Hall',
  location: 'Nairobi',
  deliveryMode: 'IN_PERSON',
  startAt: '2027-03-10T17:00:00Z',
  endAt: '2027-03-10T19:00:00Z',
  effectiveEndAt: '2027-03-10T19:00:00Z',
  stopSalesAtStart: false,
  salesStatus: 'ON_SALE',
  timezone: 'Africa/Nairobi',
  organizerType: 'CREATOR',
  organizerName: '',
  publishedAt: '2026-12-01T00:00:00Z',
  ticketTypes: [
    {
      id: 5,
      name: 'Standard',
      description: '',
      price: '500.00',
      currency: 'KES',
      quantityAvailable: 20,
      remainingQuantity: 10,
      salesStatus: 'ON_SALE',
      salesStartAt: null,
      salesEndAt: null,
      isActive: true,
      perOrderLimit: 10,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ],
}

function renderDetail() {
  vi.spyOn(eventApi, 'getPublicEvent').mockResolvedValue(baseEvent)
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/events/an-evening-reading']}>
        <Routes>
          <Route path="/events/:slug" element={<EventDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('EventDetailPage sales states', () => {
  async function waitForLoaded() {
    await screen.findByText('A reading.')
  }

  it('allows checkout while tickets are on sale', async () => {
    renderDetail()
    await waitForLoaded()
    expect(screen.getByRole('status')).toHaveTextContent('Tickets on sale')
    const button = screen.getByRole('button', { name: 'Pay for tickets' })
    expect(button).toBeEnabled()
  })

  it('disables the button and labels the state when sales have not started', async () => {
    baseEvent.salesStatus = 'NOT_STARTED'
    baseEvent.ticketTypes[0].salesStatus = 'NOT_STARTED'
    renderDetail()
    await waitForLoaded()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sales have not started',
    )
    expect(
      screen.getByRole('button', { name: 'Sales have not started' }),
    ).toBeDisabled()
  })

  it('disables the button when sales are closed', async () => {
    baseEvent.salesStatus = 'SALES_CLOSED'
    baseEvent.ticketTypes[0].salesStatus = 'SALES_CLOSED'
    renderDetail()
    await waitForLoaded()
    expect(screen.getByRole('status')).toHaveTextContent('Sales closed')
    expect(screen.getByRole('button', { name: 'Sales closed' })).toBeDisabled()
  })

  it('shows ended and sold out states as disabled', async () => {
    baseEvent.salesStatus = 'EVENT_ENDED'
    baseEvent.ticketTypes[0].salesStatus = 'EVENT_ENDED'
    const { unmount } = renderDetail()
    await waitForLoaded()
    expect(screen.getByRole('status')).toHaveTextContent(
      'This event has ended',
    )
    expect(
      screen.getByRole('button', { name: 'This event has ended' }),
    ).toBeDisabled()
    unmount()

    baseEvent.salesStatus = 'SOLD_OUT'
    baseEvent.ticketTypes[0].salesStatus = 'SOLD_OUT'
    baseEvent.ticketTypes[0].remainingQuantity = 0
    renderDetail()
    await waitForLoaded()
    expect(screen.getByRole('status')).toHaveTextContent('Sold out')
    expect(screen.getByRole('button', { name: 'Sold out' })).toBeDisabled()
  })
})
