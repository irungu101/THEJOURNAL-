import { getJson, patchJson, postJson, putJson } from '../auth/apiClient'

export interface PickupPoint {
  id: number
  name: string
  address: string
  phone?: string
  map_url?: string
  hours: string
  notes: string
  is_active: boolean
  display_order: number
  product_ids: number[]
  created_at?: string
  updated_at?: string
}

export interface DeliveryArea {
  id: number
  name: string
  fee: string
  estimated_time?: string
  is_active: boolean
  display_order: number
}

export interface PublicShopSettings {
  collection_address: string
  collection_hours: string
  instructions: string
  confirmation_time_message: string
  delivery_enabled: boolean
  delivery_fee: string
  free_delivery_threshold?: string | null
  minimum_order?: string | null
  pickup_points?: PickupPoint[]
  delivery_areas?: DeliveryArea[]
}

export interface SavedCartItem {
  productId: number
  variantId?: number | null
  slug?: string
  name: string
  variantName?: string
  price: number
  imageUrl?: string
  quantity: number
  stock?: number | null
  pickupEnabled?: boolean
  deliveryEnabled?: boolean
}

export interface StudioShopSetup {
  has_pickup_point: boolean
  has_product: boolean
  shop_enabled: boolean
  complete: boolean
}

export interface StudioShopSettings {
  collection_address: string
  collection_hours: string
  instructions: string
  confirmation_time_message: string
  delivery_enabled: boolean
  delivery_fee: string
  free_delivery_threshold: string | null
  minimum_order: string | null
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
  pickup_point_name: string
  pickup_point_address: string
  pickup_point_hours: string
  pickup_point_phone?: string
  delivery_area_name: string
  delivery_area_estimated_time?: string
  delivery_area_fee: string | null
  subtotal: string
  delivery_fee: string
  total: string
  currency: string
  payment_reference: string | null
  collection_code: string
  short_code?: string | null
  short_code_display?: string
  collection_qr_url?: string
  status_note: string
  owner_note: string
  paid_at: string | null
  confirmed_at: string | null
  created_at: string
  items: ShopOrderItem[]
}

export interface ShopOrderSummary {
  unread_count: number
  to_prepare_count?: number
  ready_for_pickup_count?: number
  out_for_delivery_count?: number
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
    pickup_point_id?: number | null
    delivery_area_id?: number | null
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
  getCart(): Promise<{ items: SavedCartItem[] }> {
    return getJson<{ items: SavedCartItem[] }>('/shop/me/cart/')
  },
  saveCart(items: SavedCartItem[]): Promise<{ items: SavedCartItem[] }> {
    return putJson<{ items: SavedCartItem[] }>('/shop/me/cart/', { items })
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
  getStudioOrders(
    params: {
      status?: string
      search?: string
      pickupPoint?: string
      deliveryArea?: string
      tab?: 'todo' | 'in_progress' | 'done'
    } = {},
  ): Promise<ShopOrder[]> {
    return getJson<ShopOrder[]>(
      `/shop/studio/orders/${buildQuery({
        status: params.status,
        search: params.search,
        pickup_point: params.pickupPoint,
        delivery_area: params.deliveryArea,
        tab: params.tab,
      })}`,
    )
  },
  getStudioOrderSummary(): Promise<ShopOrderSummary> {
    return getJson<ShopOrderSummary>('/shop/studio/orders/summary/')
  },
  getStudioOrder(id: number): Promise<ShopOrder> {
    return getJson<ShopOrder>(`/shop/studio/orders/${id}/`)
  },
  getPackingSlipUrl(id: number): string {
    return `/api/v1/shop/studio/orders/${id}/packing-slip/`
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
  getStudioSetup(): Promise<StudioShopSetup> {
    return getJson<StudioShopSetup>('/shop/studio/setup/')
  },
  getPickupPoints(): Promise<PickupPoint[]> {
    return getJson<PickupPoint[]>('/shop/studio/pickup-points/')
  },
  createPickupPoint(data: Partial<PickupPoint>): Promise<PickupPoint> {
    return postJson<PickupPoint>('/shop/studio/pickup-points/', data)
  },
  updatePickupPoint(id: number, data: Partial<PickupPoint>): Promise<PickupPoint> {
    return patchJson<PickupPoint>(`/shop/studio/pickup-points/${id}/`, data)
  },
  async deactivatePickupPoint(id: number): Promise<void> {
    await import('../auth/apiClient').then(({ deleteJson }) =>
      deleteJson(`/shop/studio/pickup-points/${id}/`),
    )
  },
  getDeliveryAreas(): Promise<DeliveryArea[]> {
    return getJson<DeliveryArea[]>('/shop/studio/delivery-areas/')
  },
  createDeliveryArea(data: Partial<DeliveryArea>): Promise<DeliveryArea> {
    return postJson<DeliveryArea>('/shop/studio/delivery-areas/', data)
  },
  updateDeliveryArea(id: number, data: Partial<DeliveryArea>): Promise<DeliveryArea> {
    return patchJson<DeliveryArea>(`/shop/studio/delivery-areas/${id}/`, data)
  },
  async deactivateDeliveryArea(id: number): Promise<void> {
    await import('../auth/apiClient').then(({ deleteJson }) =>
      deleteJson(`/shop/studio/delivery-areas/${id}/`),
    )
  },
  lookupCollectOrder(code: string): Promise<ShopOrder> {
    return getJson<ShopOrder>(`/shop/studio/collect/lookup/${buildQuery({ code })}`)
  },
}
