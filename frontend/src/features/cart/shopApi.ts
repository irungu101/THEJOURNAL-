import { getJson, patchJson, postJson } from '../auth/apiClient'

export interface PublicShopSettings {
  collection_address: string
  collection_hours: string
  instructions: string
  confirmation_time_message: string
  delivery_enabled: boolean
  delivery_fee: string
}

export interface StudioShopSettings {
  collection_address: string
  collection_hours: string
  instructions: string
  confirmation_time_message: string
  delivery_enabled: boolean
  delivery_fee: string
  low_stock_threshold: number
  updated_at: string
}

export interface ShopOrderItem {
  id: number
  product: number
  variant: number | null
  product_name: string
  variant_name: string
  sku: string
  unit_price: string
  quantity: number
  line_total: string
  image_url: string
}

export interface ShopOrder {
  id: number
  order_number: string
  status: string
  status_display: string
  fulfilment_method: string
  fulfilment_method_display: string
  customer_name: string
  phone: string
  email: string
  note: string
  delivery_address: string
  delivery_city: string
  delivery_region: string
  subtotal: string
  delivery_fee: string
  total: string
  currency: string
  payment_reference: string | null
  collection_code: string
  status_note: string
  owner_note: string
  paid_at: string | null
  confirmed_at: string | null
  created_at: string
  items: ShopOrderItem[]
}

export interface ShopOrderSummary {
  unread_count: number
  needs_attention_count: number
}

export interface ShopCheckoutPayload {
  items: Array<{ product_id: number; variant_id?: number | null; quantity: number }>
  customer: {
    full_name: string
    phone: string
    email: string
    note?: string
    address?: string
    city?: string
    region?: string
  }
  fulfilment_method: 'COLLECTION' | 'DELIVERY'
}

function buildQuery(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, value)
  }
  const query = search.toString()
  return query ? `?${query}` : ''
}

export const shopApi = {
  getPublicSettings(): Promise<PublicShopSettings> {
    return getJson<PublicShopSettings>('/shop/settings/')
  },
  async initializeCheckout(payload: ShopCheckoutPayload): Promise<{
    authorizationUrl: string
    reference: string
    orderNumber: string
  }> {
    const response = await postJson<{
      status: string
      authorization_url: string
      reference: string
      order_number: string
    }>('/payments/shop/initialize/', { ...payload } as Record<string, unknown>)
    return {
      authorizationUrl: response.authorization_url,
      reference: response.reference,
      orderNumber: response.order_number,
    }
  },
  getOrders(): Promise<ShopOrder[]> {
    return getJson<ShopOrder[]>('/shop/me/orders/')
  },
  getOrder(id: number): Promise<ShopOrder> {
    return getJson<ShopOrder>(`/shop/me/orders/${id}/`)
  },
  resendReceipt(id: number): Promise<{ sent: boolean }> {
    return postJson<{ sent: boolean }>(`/shop/me/orders/${id}/resend-receipt/`, {})
  },
  getStudioOrders(params: { status?: string; search?: string } = {}): Promise<ShopOrder[]> {
    return getJson<ShopOrder[]>(
      `/shop/studio/orders/${buildQuery({ status: params.status, search: params.search })}`,
    )
  },
  getStudioOrderSummary(): Promise<ShopOrderSummary> {
    return getJson<ShopOrderSummary>('/shop/studio/orders/summary/')
  },
  getStudioOrder(id: number): Promise<ShopOrder> {
    return getJson<ShopOrder>(`/shop/studio/orders/${id}/`)
  },
  updateStudioOrderNote(id: number, ownerNote: string): Promise<ShopOrder> {
    return patchJson<ShopOrder>(`/shop/studio/orders/${id}/`, { owner_note: ownerNote })
  },
  transitionStudioOrder(id: number, status: string, note = ''): Promise<ShopOrder> {
    return postJson<ShopOrder>(`/shop/studio/orders/${id}/transition/`, { status, note })
  },
  collectOrder(code: string): Promise<ShopOrder> {
    return postJson<ShopOrder>('/shop/studio/collect/', { code })
  },
  getStudioSettings(): Promise<StudioShopSettings> {
    return getJson<StudioShopSettings>('/shop/studio/settings/')
  },
  updateStudioSettings(data: Partial<StudioShopSettings>): Promise<StudioShopSettings> {
    return patchJson<StudioShopSettings>('/shop/studio/settings/', data)
  },
}
