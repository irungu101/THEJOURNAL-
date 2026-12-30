export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
export type EventDeliveryMode = 'IN_PERSON' | 'ONLINE'
export type EventOrganizerType = 'CREATOR' | 'EXTERNAL'

export interface EventTicketType {
  id: number
  name: string
  description: string
  price: string
  currency: string
  quantityAvailable: number
  remainingQuantity?: number
  salesStatus?: string
  salesStartAt: string | null
  salesEndAt: string | null
  isActive: boolean
  perOrderLimit?: number
  createdAt: string
  updatedAt: string
}

export interface CreatorEvent {
  id: number
  title: string
  slug: string
  description: string
  coverImageUrl: string
  venue: string
  location: string
  deliveryMode: EventDeliveryMode
  startAt: string
  endAt: string | null
  multiDay?: boolean
  effectiveEndAt?: string | null
  salesStartAt?: string | null
  salesEndAt?: string | null
  stopSalesAtStart?: boolean
  salesStatus?: string
  timezone: string
  organizerType?: EventOrganizerType
  organizerName?: string
  organizerEmail?: string
  organizerPhone?: string
  status: EventStatus
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  ticketTypes: EventTicketType[]
}

export interface EventPayload {
  title: string
  slug: string
  description: string
  coverImageUrl: string
  venue: string
  location: string
  deliveryMode: EventDeliveryMode
  startAt: string
  endAt: string | null
  multiDay?: boolean
  salesStartAt?: string | null
  salesEndAt?: string | null
  stopSalesAtStart: boolean
  timezone: string
  organizerType?: EventOrganizerType
  organizerName?: string
  organizerEmail?: string
  organizerPhone?: string
  status: EventStatus
}

export interface TicketTypePayload {
  name: string
  description: string
  price: string
  currency: string
  quantityAvailable: number
  salesStartAt?: string | null
  salesEndAt?: string | null
  isActive: boolean
}

export interface EventFilters {
  search?: string
  status?: EventStatus | ''
  page?: number
  pageSize?: number
}

export interface EventPage<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface PublicEvent {
  id: number
  title: string
  slug: string
  description: string
  coverImageUrl: string
  venue: string
  location: string
  deliveryMode: EventDeliveryMode
  startAt: string
  endAt: string | null
  multiDay?: boolean
  effectiveEndAt?: string | null
  salesStartAt?: string | null
  salesEndAt?: string | null
  stopSalesAtStart?: boolean
  salesStatus?: string
  status?: string
  timezone: string
  organizerType?: EventOrganizerType
  organizerName?: string
  publishedAt: string | null
  ticketTypes?: EventTicketType[]
}

export interface PublicEventDetail extends PublicEvent {
  ticketTypes: EventTicketType[]
}

export interface EventTicketCheckoutPayload {
  ticket_type_id: number
  quantity: number
  holder_name: string
  holder_email: string
}

export interface EventTicketOrder {
  id: number
  eventId: number
  eventSlug: string
  eventTitle: string
  eventStartAt?: string | null
  eventVenue?: string
  eventLocation?: string
  ticketTypeName: string
  quantity: number
  unitPrice: string
  amount: string
  currency: string
  status: 'PENDING' | 'SUCCESSFUL' | 'FAILED' | 'REFUNDED' | 'CANCELLED'
  transactionReference: string
  holderName: string
  holderEmail: string
  paymentFees: string
  purchasedAt: string | null
  createdAt: string
  tickets: Array<{
    id: number
    ticketIndex: number
    code: string
    shortCode?: string | null
    shortCodeDisplay?: string
    holderName: string
    checkedInAt: string | null
  }>
}

export interface EventTicketVerification {
  status: 'successful' | 'pending' | 'failed'
  reference: string
  order?: {
    id: number
    eventId: number
    eventSlug: string
    eventTitle: string
    ticketTypeName: string
    quantity: number
    amount: string
    currency: string
    tickets: Array<{
      id: number
      code: string
      holderName: string
      ticketIndex: number
    }>
  }
}
