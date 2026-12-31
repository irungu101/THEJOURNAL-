import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ticketApi } from '../features/events/ticketApi'
import StudioScanPage from './StudioScanPage'
import TicketPage from './TicketPage'
import VerifyPage from './VerifyPage'

const ticketOrder = {
  id: 7,
  event: 1,
  eventSlug: 'future-talk',
  eventTitle: 'Future Talk',
  eventStartAt: '2027-01-10T15:00:00Z',
  eventEndAt: null,
  eventVenue: 'Nairobi Hall',
  eventLocation: '',
  eventDeliveryMode: 'IN_PERSON',
  ticketTypeName: 'Standard',
  quantity: 1,
  amount: '500.00',
  currency: 'KES',
  status: 'SUCCESSFUL',
  transactionReference: 'TKT-FREE-1',
  holderName: 'Amina Njeri',
  holderEmail: 'reader@example.test',
  purchasedAt: '2026-12-26T10:00:00Z',
  tickets: [
    {
      id: 1,
      ticketIndex: 0,
      code: 'ABCDEFGHJKLMNPQRSTUVWXYZ2345',
      holderName: 'Amina Njeri',
      checkedInAt: null,
      qrUrl: '/api/v1/verify/ABCDEFGHJKLMNPQRSTUVWXYZ2345/qr/',
    },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 6 public verification and tickets', () => {
  it('public verify page shows only generic information and the staff notice', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          kind: 'ticket',
          valid: true,
          message: 'Valid ticket for Future Talk',
          notice: 'Ticket checking is for event staff. Log in as staff to check in.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    render(
      <MemoryRouter initialEntries={['/verify/ABCDEFGHJKLMNPQRSTUVWXYZ2345']}>
        <Routes>
          <Route element={<VerifyPage />} path="/verify/:code" />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Valid ticket for Future Talk')).toBeInTheDocument()
    expect(
      screen.getByText('Ticket checking is for event staff. Log in as staff to check in.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Amina/)).not.toBeInTheDocument()
    expect(screen.queryByText(/reader@example/)).not.toBeInTheDocument()
  })

  it('ticket page shows a large QR, readable code, and PDF buttons', async () => {
    vi.spyOn(ticketApi, 'getTicket').mockResolvedValue(ticketOrder)
    render(
      <MemoryRouter initialEntries={['/tickets/7']}>
        <Routes>
          <Route element={<TicketPage />} path="/tickets/:ticketId" />
        </Routes>
      </MemoryRouter>,
    )
    const qr = await screen.findByAltText('QR code for ticket 1')
    expect(qr).toHaveAttribute(
      'src',
      '/api/v1/verify/ABCDEFGHJKLMNPQRSTUVWXYZ2345/qr/',
    )
    expect(screen.getByText('ABCDEFGHJKLMNPQRSTUVWXYZ2345')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Show ticket' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Download/i }))
    expect(screen.getByRole('menuitem', { name: /Ticket \(PDF\)/i })).toHaveAttribute(
      'href', '/api/v1/tickets/7/pdf/',
    )
    expect(screen.getByRole('menuitem', { name: /Receipt \(PDF\)/i })).toHaveAttribute(
      'href', '/api/v1/receipts/TKT-FREE-1/pdf/',
    )
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu', { name: 'Download' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Print ticket/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Print receipt/i })).not.toBeInTheDocument()
  })

  it('scan screen looks up a ticket and checks it in', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/auth/csrf/')) {
        return new Response(JSON.stringify({ csrf_token: 'test-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/studio/verify/') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ detail: 'Checked in Amina Njeri for Future Talk.', status: 'checked_in' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          kind: 'ticket',
          valid: true,
          used: false,
          holder_name: 'Amina Njeri',
          event: 'Future Talk',
          ticket_type: 'Standard',
          code: 'ABCDEFGHJKLMNPQRSTUVWXYZ2345',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    render(
      <MemoryRouter>
        <StudioScanPage />
      </MemoryRouter>,
    )
    await userEvent.type(screen.getByLabelText(/Ticket or collection code/i), 'ABCDEFGHJKLMNPQRSTUVWXYZ2345')
    await userEvent.click(screen.getByRole('button', { name: /Look up/i }))
    expect(await screen.findByText('Amina Njeri')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Check in$/i }))
    expect(await screen.findByText(/Checked in Amina Njeri for Future Talk/)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/studio/verify/'),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(screen.getByText(/Checked in Amina Njeri for Future Talk/)).toBeInTheDocument()
  })

  it('a second scan shows already used from the server', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/auth/csrf/')) {
        return new Response(JSON.stringify({ csrf_token: 'test-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/studio/verify/') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ detail: 'Already used at 26 Dec 2026, 10:00 by Staff' }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          kind: 'ticket',
          used: false,
          holder_name: 'Amina Njeri',
          event: 'Future Talk',
          code: 'ABCDEFGHJKLMNPQRSTUVWXYZ2345',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    render(
      <MemoryRouter>
        <StudioScanPage />
      </MemoryRouter>,
    )
    await userEvent.type(screen.getByLabelText(/Ticket or collection code/i), 'ABCDEFGHJKLMNPQRSTUVWXYZ2345')
    await userEvent.click(screen.getByRole('button', { name: /Look up/i }))
    await userEvent.click(await screen.findByRole('button', { name: /^Check in$/i }))
    await waitFor(() =>
      expect(screen.getAllByText(/Already used at 26 Dec 2026, 10:00/i).length).toBeGreaterThan(0),
    )
    expect(screen.queryByRole('button', { name: /^Check in$/i })).not.toBeInTheDocument()
  })

  it('jsQR is loaded dynamically and only on the scanner page', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const scanSource = fs.readFileSync(path.resolve(__dirname, 'StudioScanPage.tsx'), 'utf8')
    const ticketSource = fs.readFileSync(path.resolve(__dirname, 'TicketPage.tsx'), 'utf8')
    expect(scanSource).toContain("import('jsqr')")
    expect(scanSource).not.toContain("from 'jsqr'")
    expect(ticketSource).not.toContain('jsqr')
  })
})
