import { deleteJson, getJson, patchJson, postJson } from '../auth/apiClient'

export interface OrganiseCategory {
  id: number
  name: string
  slug: string
  description: string
  display_order: number
  is_active: boolean
  article_count: number
}

export interface OrganiseTag {
  id: number
  name: string
  slug: string
  article_count: number
}

export interface SubscriberRow {
  id: number
  email: string
  status: 'ACTIVE' | 'PENDING' | 'UNSUBSCRIBED'
  status_label: string
  joined_at: string
  confirmed_at: string | null
}

export interface EventDashboard {
  event: { id: number; title: string; slug: string }
  capacity: number
  tickets_sold: number
  checked_in: number
  revenue: string
  currency: string
  orders: Array<{
    id: number
    holder_name: string
    holder_email: string
    quantity: number
    amount: string
    status: string
    created_at: string
  }>
}

export const organiseApi = {
  listCategories(): Promise<{ count: number; results: OrganiseCategory[] }> {
    return getJson('/studio/categories/')
  },
  createCategory(data: { name: string; display_order?: number }): Promise<OrganiseCategory> {
    return postJson('/studio/categories/', data)
  },
  updateCategory(
    id: number,
    data: Partial<Pick<OrganiseCategory, 'name' | 'display_order' | 'description' | 'is_active'>>,
  ): Promise<OrganiseCategory> {
    return patchJson(`/studio/categories/${id}/`, data)
  },
  deleteCategory(id: number, moveTo?: number): Promise<void> {
    return deleteJson(`/studio/categories/${id}/`, moveTo ? { move_to: moveTo } : undefined)
  },
  listTags(): Promise<{ count: number; results: OrganiseTag[] }> {
    return getJson('/studio/tags/')
  },
  createTag(data: { name: string }): Promise<OrganiseTag> {
    return postJson('/studio/tags/', data)
  },
  updateTag(id: number, data: { name: string }): Promise<OrganiseTag> {
    return patchJson(`/studio/tags/${id}/`, data)
  },
  mergeTag(id: number, target: number): Promise<{ merged_into: number; moved_articles: number; article_count: number }> {
    return postJson(`/studio/tags/${id}/merge/`, { target })
  },
  deleteTag(id: number): Promise<void> {
    return deleteJson(`/studio/tags/${id}/`)
  },
  listSubscribers(params: { search?: string; status?: string }): Promise<{ count: number; results: SubscriberRow[] }> {
    const query = new URLSearchParams()
    if (params.search) query.set('search', params.search)
    if (params.status) query.set('status', params.status)
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return getJson(`/studio/newsletter/subscribers/${suffix}`)
  },
  removeSubscriber(id: number): Promise<void> {
    return deleteJson(`/studio/newsletter/subscribers/${id}/`)
  },
  getEventDashboard(eventId: number): Promise<EventDashboard> {
    return getJson(`/studio/events/${eventId}/dashboard/`)
  },
  resendTicket(eventId: number, orderId: number): Promise<{ sent: boolean; detail: string }> {
    return postJson(`/studio/events/${eventId}/resend-ticket/`, { order_id: orderId })
  },
}
