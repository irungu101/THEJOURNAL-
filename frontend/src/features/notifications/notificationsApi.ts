import { getJson, postJson } from '../auth/apiClient'

export interface AppNotification {
  id: number
  kind:
    | 'MENTIONED'
    | 'REPLIED'
    | 'PRIVATE_MESSAGE'
    | 'REWARD_RECEIVED'
    | 'ORDER_READY'
    | 'ORDER_PAID'
    | 'ORDER_CONFIRMED'
    | 'MODERATION'
  text: string
  link: string
  read: boolean
  created_at: string
}

export interface NotificationPage {
  results: AppNotification[]
  unread_count: number
  has_more: boolean
  page: number
}

export const notificationsApi = {
  list(page = 1): Promise<NotificationPage> {
    return getJson<NotificationPage>(`/notifications/?page=${page}`)
  },
  async count(): Promise<number> {
    const response = await getJson<{ unread_count: number }>('/notifications/count/')
    return Number(response.unread_count) || 0
  },
  markRead(id: number): Promise<{ read: boolean }> {
    return postJson<{ read: boolean }>(`/notifications/${id}/read/`, {})
  },
  markAllRead(): Promise<{ marked_read: number }> {
    return postJson<{ marked_read: number }>('/notifications/read-all/', {})
  },
}
