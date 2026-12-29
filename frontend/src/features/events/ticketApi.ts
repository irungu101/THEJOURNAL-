import { getJson, postJson } from '../auth/apiClient'

export interface ReaderTicket {
  id: number
  event: number
  eventSlug: string
  eventTitle: string
  eventStartAt: string | null
  eventEndAt: string | null
  eventVenue: string
  eventLocation: string
  eventDeliveryMode: string
  ticketTypeName: string
  quantity: number
  amount: string
  currency: string
  status: string
  transactionReference: string
  holderName: string
  holderEmail: string
  purchasedAt: string | null
  tickets: Array<{ id: number; ticketIndex: number; code: string; shortCode?: string | null; shortCodeDisplay?: string; holderName: string; checkedInAt: string | null; qrUrl?: string }>
}

interface RawTicketOrder {
  id: number
  event: number
  event_slug: string
  event_title: string
  event_start_at?: string | null
  event_end_at?: string | null
  event_venue?: string
  event_location?: string
  event_delivery_mode?: string
  ticket_type_name: string
  quantity: number
  amount: string
  currency: string
  status: string
  transaction_reference: string
  holder_name: string
  holder_email: string
  tickets: Array<{ id: number; ticket_index: number; code: string; short_code?: string | null; short_code_display?: string; holder_name: string; checked_in_at: string | null; qr_url?: string }>
  purchased_at: string | null
}

function mapTicket(raw: RawTicketOrder): ReaderTicket {
  return {
    id: raw.id,
    event: raw.event,
    eventSlug: raw.event_slug,
    eventTitle: raw.event_title,
    eventStartAt: raw.event_start_at ?? null,
    eventEndAt: raw.event_end_at ?? null,
    eventVenue: raw.event_venue ?? '',
    eventLocation: raw.event_location ?? '',
    eventDeliveryMode: raw.event_delivery_mode ?? 'IN_PERSON',
    ticketTypeName: raw.ticket_type_name,
    quantity: raw.quantity,
    amount: raw.amount,
    currency: raw.currency,
    status: raw.status,
    transactionReference: raw.transaction_reference,
    holderName: raw.holder_name,
    holderEmail: raw.holder_email,
    purchasedAt: raw.purchased_at,
    tickets: (raw.tickets ?? []).map((ticket) => ({
      id: ticket.id,
      ticketIndex: ticket.ticket_index,
      code: ticket.code,
      shortCode: ticket.short_code,
      shortCodeDisplay: ticket.short_code_display,
      holderName: ticket.holder_name,
      checkedInAt: ticket.checked_in_at,
      qrUrl: ticket.qr_url,
    })),
  }
}

export const ticketApi = {
  async getTicket(id: number): Promise<ReaderTicket> {
    return mapTicket(await getJson<RawTicketOrder>(`/events/me/tickets/${id}/`))
  },
  resend(id: number): Promise<{ sent: boolean; detail: string }> {
    return postJson<{ sent: boolean; detail: string }>(`/events/me/tickets/${id}/resend/`, {})
  },
}
