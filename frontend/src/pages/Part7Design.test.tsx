import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ticketApi } from '../features/events/ticketApi'
import TicketPage from './TicketPage'
import VerifyPage from './VerifyPage'

const baseOrder = {
  id: 9,
  event: 2,
  eventSlug: 'future-talk',
  eventTitle: 'Future Talk',
  eventStartAt: '2027-01-10T15:00:00Z',
  eventEndAt: null,
  eventVenue: 'Nairobi Hall',
  eventLocation: '',
  eventDeliveryMode: 'IN_PERSON',
  ticketTypeName: 'Standard',
  quantity: 2,
  amount: '0.00',
  currency: 'KES',
  status: 'SUCCESSFUL',
  transactionReference: 'TKT-PART7',
  holderName: 'Amina Njeri',
  holderEmail: 'reader@example.test',
  purchasedAt: '2026-12-26T10:00:00Z',
  tickets: [
    {
      id: 11,
      ticketIndex: 0,
      code: 'CODEONE1234567890ABCD',
      holderName: 'Amina Njeri',
      checkedInAt: null,
      qrUrl: '/api/v1/verify/CODEONE1234567890ABCD/qr/',
    },
    {
      id: 12,
      ticketIndex: 1,
      code: 'CODETWO1234567890ABCD',
      holderName: 'Amina Njeri',
      checkedInAt: null,
      qrUrl: '/api/v1/verify/CODETWO1234567890ABCD/qr/',
    },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 7 branded tickets, passes and verification', () => {
  it('ticket page has branded card, show-ticket full screen mode and PNG download', async () => {
    vi.spyOn(ticketApi, 'getTicket').mockResolvedValue(baseOrder)
    render(
      <MemoryRouter initialEntries={['/tickets/9']}>
        <Routes>
          <Route element={<TicketPage />} path="/tickets/:ticketId" />
        </Routes>
      </MemoryRouter>,
    )
    expect((await screen.findAllByText('Future Talk')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Admit one/i).length).toBeGreaterThan(0)
    expect(screen.getAllByAltText('The Journal').length).toBeGreaterThan(0)
    const showButtons = screen.getAllByRole('button', { name: 'Show ticket' })
    expect(showButtons).toHaveLength(2)
    const downloadButtons = screen.getAllByRole('button', { name: /Download/i })
    fireEvent.click(downloadButtons[0])
    const pdfLink = screen.getAllByRole('menuitem', { name: /Ticket \(PDF\)/i })[0]
    expect(pdfLink).toHaveAttribute('href', '/api/v1/tickets/9/pdf/')
  })

  it('ticket print stylesheet fits one ticket per page', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const css = fs.readFileSync(path.resolve(__dirname, 'TicketPage.css'), 'utf8')
    expect(css).toContain('@page')
    expect(css).toContain('size: A5')
    expect(css).toContain('break-after: page')
    const receiptCss = fs.readFileSync(path.resolve(__dirname, 'ShopPages.css'), 'utf8')
    expect(receiptCss).toContain('@media print')
    expect(receiptCss).toContain('break-inside: avoid')
  })

  it('public verify page shows green valid, amber used and red invalid states', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          kind: 'ticket',
          valid: true,
          status: 'valid',
          message: 'Valid ticket for Future Talk',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    const { unmount } = render(
      <MemoryRouter initialEntries={['/verify/ABC']}>
        <Routes>
          <Route element={<VerifyPage />} path="/verify/:code" />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Valid')).toBeInTheDocument()
    unmount()

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          kind: 'ticket',
          valid: true,
          used: true,
          status: 'used',
          used_at_label: '26 Dec 2026, 10:00',
          message: 'Already used at 26 Dec 2026, 10:00',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    const second = render(
      <MemoryRouter initialEntries={['/verify/ABC']}>
        <Routes>
          <Route element={<VerifyPage />} path="/verify/:code" />
        </Routes>
      </MemoryRouter>,
    )
    expect((await screen.findAllByText('Already used at 26 Dec 2026, 10:00')).length).toBeGreaterThan(0)
    expect(second.container.querySelector('.verify-status.is-used')).toBeTruthy()
    second.unmount()

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          reason: 'not_found',
          detail: 'No code matches "NOPE". Check the code and try again.',
          message: 'No code matches "NOPE". Check the code and try again.',
        }),
        {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    )
    const third = render(
      <MemoryRouter initialEntries={['/verify/NOPE']}>
        <Routes>
          <Route element={<VerifyPage />} path="/verify/:code" />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Code not found')).toBeInTheDocument()
    expect(third.container.querySelector('.verify-status.is-invalid')).toBeTruthy()
  })
})
