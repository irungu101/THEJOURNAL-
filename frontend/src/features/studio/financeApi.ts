import { getJson, patchJson } from '../auth/apiClient'

export interface FinancialSummary {
  generated_at: string
  categories: Record<
    'memberships' | 'article_purchases' | 'products' | 'event_tickets',
    Array<{
      currency: string
      gross: string
      fees: string
      net: string
      transaction_count: number
    }>
  >
  refunds: Array<{ currency: string; amount: string; transaction_count: number }>
  pending: Array<{
    transaction_type: string
    category: string
    currency: string
    amount: string
    transaction_count: number
  }>
  failed: Array<{
    transaction_type: string
    category: string
    currency: string
    amount: string
    transaction_count: number
  }>
  organiser_settlements: Array<{
    event_id: number
    event_title: string
    organizer_name: string
    organizer_email: string
    decision: 'REMIT_NET' | 'PLATFORM_RETAINS'
    commission_percent: string
    currency: string
    gross_amount: string
    provider_fees: string
    net_amount: string
    organiser_amount_owed: string
    payout_reference: string
    payout_amount: string | null
    payout_at: string | null
    payout_notes: string
  }>
  notes: Record<string, string>
}

export interface StudioProductOrder {
  id: number
  product: number
  product_slug: string
  product_name: string
  product_type: 'PHYSICAL' | 'DIGITAL' | 'SERVICE'
  quantity: number
  unit_price: string
  amount: string
  currency: string
  status: string
  transaction_reference: string
  recipient_name: string
  phone: string
  address_line_1: string
  address_line_2: string
  city: string
  region: string
  postal_code: string
  country: string
  digital_delivery_url: string
  payment_fees: string
  fulfilment_status: 'NOT_STARTED' | 'PROCESSING' | 'SHIPPED' | 'COMPLETED'
  purchased_at: string | null
  created_at: string
}

export interface StudioTicketOrder {
  id: number
  event: number
  event_slug: string
  event_title: string
  ticket_type_name: string
  quantity: number
  amount: string
  currency: string
  status: string
  transaction_reference: string
  holder_name: string
  holder_email: string
  tickets: Array<{ id: number; code: string; holder_name: string; ticket_index: number }>
  purchased_at: string | null
  created_at: string
}

export interface EventSettlement {
  id: number
  event: number
  event_title: string
  decision: 'REMIT_NET' | 'PLATFORM_RETAINS'
  commission_percent: string
  gross_amount: string
  provider_fees: string
  net_amount: string
  organiser_amount_owed: string
  payout_reference: string
  payout_amount: string | null
  payout_at: string | null
  payout_notes: string
  updated_at?: string
}

interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface FinanceDashboard {
  range: { key: string; start: string; end: string }
  range_total: string
  range_refunds: string
  range_net: string
  range_pending: string
  sources: Array<{ source: string; label: string; amount: string; count: number; share: number }>
  chart: Array<{ date: string; amount: string }>
  top_readers: Array<{ reader_id: number; email: string; name: string; amount: string; count: number }>
  top_articles: Array<{ title: string; slug: string; count: number; amount: string }>
  top_products: Array<{ name: string; quantity: number; amount: string }>
  top_events: Array<{ title: string; orders: number; tickets: number; amount: string }>
  cards: {
    today: string
    this_week: string
    this_month: string
    all_time: string
    net_after_refunds?: string
    pending: string
  }
  operational: {
    orders_awaiting_collection: number
    payments_needing_attention: number
    low_stock_products: number
    upcoming_events: Array<{ id: number; title: string; start_at: string; tickets_sold: number }>
    value_given_away: string
    has_data: boolean
  }
}

export interface FinanceTransactionRow {
  reference: string
  type: string
  description: string
  customer: string
  amount: string
  currency: string
  status: string
  created_at: string
}

export interface FinanceTransactionPage {
  count: number
  page: number
  page_size: number
  has_more: boolean
  results: FinanceTransactionRow[]
}

function financeQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const query = search.toString()
  return query ? `?${query}` : ''
}

export const financeApi = {
  getDashboard: (range: string, start?: string, end?: string) =>
    getJson<FinanceDashboard>(`/studio/finance/${financeQuery({ range, start, end })}`),
  getTransactions: (params: {
    range: string
    start?: string
    end?: string
    search?: string
    type?: string
    page?: number
  }) => getJson<FinanceTransactionPage>(`/studio/finance/transactions/${financeQuery(params)}`),
  getFinancialSummary: () =>
    getJson<FinancialSummary>('/studio/financial-summary/'),
  getProductOrders: () =>
    getJson<Paginated<StudioProductOrder>>('/studio/product-orders/'),
  updateProductOrder: (id: number, orderStatus: string) =>
    patchJson<StudioProductOrder>(`/studio/product-orders/${id}/`, {
      order_status: orderStatus,
    }),
  getTicketOrders: () =>
    getJson<Paginated<StudioTicketOrder>>('/studio/ticket-orders/'),
  getSettlement: (eventId: number) =>
    getJson<EventSettlement>(`/studio/events/${eventId}/settlement/`),
  updateSettlement: (
    eventId: number,
    payload: Partial<{
      decision: 'REMIT_NET' | 'PLATFORM_RETAINS'
      commission_percent: string
      payout_reference: string
      payout_amount: string | null
      payout_notes: string
    }>,
  ) => patchJson<EventSettlement>(`/studio/events/${eventId}/settlement/`, payload),
}
