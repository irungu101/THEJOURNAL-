import { getJson, postJson } from '../auth/apiClient'

export interface PublicShopSettings {
  collection_address: string
  collection_hours: string
  instructions: string
  delivery_enabled: boolean
  delivery_fee: string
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
  paid_at: string | null
  created_at: string
  items: ShopOrderItem[]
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
  terms_accepted: boolean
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
    }>('/payments/shop/initialize/', {
      ...payload,
      terms_accepted: true,
    })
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
}
