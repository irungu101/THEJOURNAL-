import { getJson, patchJson, postJson } from '../auth/apiClient'
import type {
  CreatorEvent,
  EventFilters,
  EventOrganizerType,
  EventPage,
  EventPayload,
  EventStatus,
  EventTicketCheckoutPayload,
  EventTicketOrder,
  EventTicketType,
  EventTicketVerification,
  PublicEvent,
  PublicEventDetail,
  TicketTypePayload,
} from './eventTypes'

interface TicketTypeResponse {
  id: number
  name: string
  description: string
  price: string
  currency: string
  quantity_available: number
  remaining_quantity?: number
  sales_status?: string
  sales_start_at: string | null
  sales_end_at: string | null
  is_active: boolean
  per_order_limit?: number
  created_at: string
  updated_at: string
}

interface EventResponse {
  id: number
  title: string
  slug: string
  description: string
  cover_image_url: string
  venue: string
  location: string
  delivery_mode: CreatorEvent['deliveryMode']
  start_at: string
  end_at: string | null
  multi_day?: boolean
  effective_end_at?: string | null
  sales_start_at?: string | null
  sales_end_at?: string | null
  stop_sales_at_start?: boolean
  sales_status?: string
  timezone: string
  organizer_type?: EventOrganizerType
  organizer_name?: string
  organizer_email?: string
  organizer_phone?: string
  status?: EventStatus
  published_at: string | null
  created_at?: string
  updated_at?: string
  ticket_types?: TicketTypeResponse[]
}

interface PageResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value))
    }
  }
  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

function toTicketType(ticket: TicketTypeResponse): EventTicketType {
  return {
    id: ticket.id,
    name: ticket.name,
    description: ticket.description,
    price: ticket.price,
    currency: ticket.currency,
    quantityAvailable: ticket.quantity_available,
    remainingQuantity: ticket.remaining_quantity ?? ticket.quantity_available,
    salesStatus: ticket.sales_status,
    salesStartAt: ticket.sales_start_at,
    salesEndAt: ticket.sales_end_at,
    isActive: ticket.is_active,
    perOrderLimit: ticket.per_order_limit ?? 10,
    createdAt: ticket.created_at,
    updatedAt: ticket.updated_at,
  }
}

function toCreatorEvent(event: EventResponse): CreatorEvent {
  return {
    id: event.id,
    title: event.title,
    slug: event.slug,
    description: event.description,
    coverImageUrl: event.cover_image_url,
    venue: event.venue,
    location: event.location,
    deliveryMode: event.delivery_mode,
    startAt: event.start_at,
    endAt: event.end_at,
    multiDay: Boolean(event.multi_day),
    effectiveEndAt: event.effective_end_at ?? event.end_at,
    salesStartAt: event.sales_start_at ?? null,
    salesEndAt: event.sales_end_at ?? null,
    stopSalesAtStart: Boolean(event.stop_sales_at_start),
    salesStatus: event.sales_status,
    timezone: event.timezone,
    organizerType: event.organizer_type ?? 'CREATOR',
    organizerName: event.organizer_name ?? '',
    organizerEmail: event.organizer_email ?? '',
    organizerPhone: event.organizer_phone ?? '',
    status: event.status ?? 'DRAFT',
    publishedAt: event.published_at,
    createdAt: event.created_at ?? '',
    updatedAt: event.updated_at ?? '',
    ticketTypes: (event.ticket_types ?? []).map(toTicketType),
  }
}

function toPublicEvent(event: EventResponse): PublicEvent {
  return {
    id: event.id,
    title: event.title,
    slug: event.slug,
    description: event.description,
    coverImageUrl: event.cover_image_url,
    venue: event.venue,
    location: event.location,
    deliveryMode: event.delivery_mode,
    startAt: event.start_at,
    endAt: event.end_at,
    multiDay: Boolean(event.multi_day),
    effectiveEndAt: event.effective_end_at ?? event.end_at,
    salesStartAt: event.sales_start_at ?? null,
    salesEndAt: event.sales_end_at ?? null,
    stopSalesAtStart: Boolean(event.stop_sales_at_start),
    salesStatus: event.sales_status,
    timezone: event.timezone,
    organizerType: event.organizer_type ?? 'CREATOR',
    organizerName: event.organizer_name ?? '',
    status: event.status ?? 'PUBLISHED',
    publishedAt: event.published_at,
    ticketTypes: (event.ticket_types ?? []).map(toTicketType),
  }
}

interface EventTicketOrderResponse {
  id: number
  event: number
  event_slug: string
  event_title: string
  event_start_at?: string | null
  event_venue?: string
  event_location?: string
  ticket_type_name: string
  quantity: number
  unit_price: string
  amount: string
  currency: string
  status: EventTicketOrder['status']
  transaction_reference: string
  holder_name: string
  holder_email: string
  payment_fees: string
  purchased_at: string | null
  created_at: string
  tickets?: Array<{
    id: number
    ticket_index: number
    code: string
    holder_name: string
    checked_in_at: string | null
  }>
}

function toEventTicketOrder(order: EventTicketOrderResponse): EventTicketOrder {
  return {
    id: order.id,
    eventId: order.event,
    eventSlug: order.event_slug,
    eventTitle: order.event_title,
    eventStartAt: order.event_start_at ?? null,
    eventVenue: order.event_venue ?? '',
    eventLocation: order.event_location ?? '',
    ticketTypeName: order.ticket_type_name,
    quantity: order.quantity,
    unitPrice: order.unit_price,
    amount: order.amount,
    currency: order.currency,
    status: order.status,
    transactionReference: order.transaction_reference,
    holderName: order.holder_name,
    holderEmail: order.holder_email,
    paymentFees: order.payment_fees,
    purchasedAt: order.purchased_at,
    createdAt: order.created_at,
    tickets: (order.tickets ?? []).map((ticket) => ({
      id: ticket.id,
      ticketIndex: ticket.ticket_index,
      code: ticket.code,
      holderName: ticket.holder_name,
      checkedInAt: ticket.checked_in_at,
    })),
  }
}

function toPublicEventDetail(event: EventResponse): PublicEventDetail {
  return {
    ...toPublicEvent(event),
    ticketTypes: (event.ticket_types ?? []).map(toTicketType),
  }
}

function toEventPayload(payload: Partial<EventPayload>): Record<string, unknown> {
  const fieldNames: Record<keyof EventPayload, string> = {
    title: 'title',
    slug: 'slug',
    description: 'description',
    coverImageUrl: 'cover_image_url',
    venue: 'venue',
    location: 'location',
    deliveryMode: 'delivery_mode',
    startAt: 'start_at',
    endAt: 'end_at',
    multiDay: 'multi_day',
    salesStartAt: 'sales_start_at',
    salesEndAt: 'sales_end_at',
    stopSalesAtStart: 'stop_sales_at_start',
    timezone: 'timezone',
    organizerType: 'organizer_type',
    organizerName: 'organizer_name',
    organizerEmail: 'organizer_email',
    organizerPhone: 'organizer_phone',
    status: 'status',
  }
  const result: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(payload)) {
    if (value === undefined) continue
    result[fieldNames[field as keyof EventPayload]] = value
  }
  return result
}

function toTicketPayload(
  payload: Partial<TicketTypePayload>,
): Record<string, unknown> {
  const fieldNames: Record<keyof TicketTypePayload, string> = {
    name: 'name',
    description: 'description',
    price: 'price',
    currency: 'currency',
    quantityAvailable: 'quantity_available',
    salesStartAt: 'sales_start_at',
    salesEndAt: 'sales_end_at',
    isActive: 'is_active',
  }
  const result: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(payload)) {
    if (value === undefined) continue
    result[fieldNames[field as keyof TicketTypePayload]] = value
  }
  return result
}

function mapPage<Response, Item>(
  response: PageResponse<Response>,
  mapper: (item: Response) => Item,
): EventPage<Item> {
  return {
    count: response.count,
    next: response.next,
    previous: response.previous,
    results: response.results.map(mapper),
  }
}

export const eventApi = {
  async getCreatorEvents(
    filters: EventFilters = {},
  ): Promise<EventPage<CreatorEvent>> {
    const response = await getJson<PageResponse<EventResponse>>(
      `/studio/events/${buildQuery({
        search: filters.search,
        status: filters.status,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, toCreatorEvent)
  },

  async getCreatorEvent(id: number): Promise<CreatorEvent> {
    const response = await getJson<EventResponse>(`/studio/events/${id}/`)
    return toCreatorEvent(response)
  },

  async createEvent(payload: EventPayload): Promise<CreatorEvent> {
    const response = await postJson<EventResponse>(
      '/studio/events/',
      toEventPayload(payload),
    )
    return toCreatorEvent(response)
  },

  async updateEvent(
    id: number,
    payload: Partial<EventPayload>,
  ): Promise<CreatorEvent> {
    const response = await patchJson<EventResponse>(
      `/studio/events/${id}/`,
      toEventPayload(payload),
    )
    return toCreatorEvent(response)
  },

  async getTicketTypes(eventId: number): Promise<EventTicketType[]> {
    const response = await getJson<TicketTypeResponse[]>(
      `/studio/events/${eventId}/tickets/`,
    )
    return response.map(toTicketType)
  },

  async createTicketType(
    eventId: number,
    payload: TicketTypePayload,
  ): Promise<EventTicketType> {
    const response = await postJson<TicketTypeResponse>(
      `/studio/events/${eventId}/tickets/`,
      toTicketPayload(payload),
    )
    return toTicketType(response)
  },

  async updateTicketType(
    eventId: number,
    ticketId: number,
    payload: Partial<TicketTypePayload>,
  ): Promise<EventTicketType> {
    const response = await patchJson<TicketTypeResponse>(
      `/studio/events/${eventId}/tickets/${ticketId}/`,
      toTicketPayload(payload),
    )
    return toTicketType(response)
  },

  async getPublicEvents(page = 1): Promise<EventPage<PublicEvent>> {
    const response = await getJson<PageResponse<EventResponse>>(
      `/events/${buildQuery({ page })}`,
    )
    return mapPage(response, toPublicEvent)
  },

  async getPublicEvent(slug: string): Promise<PublicEventDetail> {
    const response = await getJson<EventResponse>(
      `/events/${encodeURIComponent(slug)}/`,
    )
    return toPublicEventDetail(response)
  },

  async initializeEventTicketCheckout(
    payload: EventTicketCheckoutPayload,
  ): Promise<{
    status: 'initialized' | 'successful'
    free?: boolean
    authorizationUrl?: string
    reference: string
    order?: { id: number }
  }> {
    const response = await postJson<{
      status: 'initialized' | 'successful'
      free?: boolean
      authorization_url?: string
      reference: string
      order?: { id: number }
    }>('/payments/event/initialize/', { ...payload } as Record<string, unknown>)
    return {
      status: response.status,
      free: response.free,
      authorizationUrl: response.authorization_url,
      reference: response.reference,
      order: response.order,
    }
  },

  async verifyEventTicket(reference: string): Promise<EventTicketVerification> {
    const response = await postJson<{
      status: EventTicketVerification['status']
      reference: string
      order?: {
        id: number
        event_id: number
        event_slug: string
        event_title: string
        ticket_type_name: string
        quantity: number
        amount: string
        currency: string
        tickets: Array<{
          id: number
          code: string
          holder_name: string
          ticket_index: number
        }>
      }
    }>('/payments/event/verify/', { reference })
    return {
      status: response.status,
      reference: response.reference,
      ...(response.order && {
        order: {
          id: response.order.id,
          eventId: response.order.event_id,
          eventSlug: response.order.event_slug,
          eventTitle: response.order.event_title,
          ticketTypeName: response.order.ticket_type_name,
          quantity: response.order.quantity,
          amount: response.order.amount,
          currency: response.order.currency,
          tickets: response.order.tickets.map((ticket) => ({
            id: ticket.id,
            code: ticket.code,
            holderName: ticket.holder_name,
            ticketIndex: ticket.ticket_index,
          })),
        },
      }),
    }
  },

  async getReaderTicketOrders(page = 1): Promise<EventPage<EventTicketOrder>> {
    const response = await getJson<PageResponse<EventTicketOrderResponse>>(
      `/events/me/tickets/${buildQuery({ page })}`,
    )
    return mapPage(response, toEventTicketOrder)
  },
}
