import { getJson, patchJson, postJson } from '../auth/apiClient'

export interface CommunityThemeSettings {
  name: string
  tagline: string
  welcome_message: string
  emoji: string
  theme_preset: string
  theme: { accent: string; background: string; surface: string; text: string }
}

export interface CommunityAuditRow {
  id: number
  actor: string
  action: string
  target_user: string | null
  target_message_id: number | null
  reason: string
  detail: string
  created_at: string
}

export interface OwnerChannel {
  id: number
  slug: string
  name: string
  description: string
  emoji: string
  owner_only_post: boolean
  display_order: number
  is_archived: boolean
}

export const THEME_PRESETS = [
  { key: 'LILAC', label: 'Lilac', preview: '#6D4AA6' },
  { key: 'FOREST', label: 'Forest', preview: '#2F6B4F' },
  { key: 'OCEAN', label: 'Ocean', preview: '#1F5F8B' },
  { key: 'SUNSET', label: 'Sunset', preview: '#B5523B' },
  { key: 'MIDNIGHT', label: 'Midnight', preview: '#8C7AE6' },
] as const

export const communityExtras = {
  getSettings(): Promise<CommunityThemeSettings> {
    return getJson<CommunityThemeSettings>('/community/settings/')
  },
  async updateSettings(payload: Partial<Record<string, string>>): Promise<CommunityThemeSettings> {
    return patchJson<CommunityThemeSettings>('/community/settings/', payload)
  },
  searchMembers(query: string): Promise<{ results: Array<{ id: number; username?: string; display_name: string }> }> {
    return getJson<{ results: Array<{ id: number; username?: string; display_name: string }> }>(
      `/community/members/search/?q=${encodeURIComponent(query)}`,
    )
  },
  getOwnerChannels(): Promise<{ results: OwnerChannel[] }> {
    return getJson<{ results: OwnerChannel[] }>('/community/owner/channels/')
  },
  createChannel(payload: Record<string, unknown>): Promise<OwnerChannel> {
    return postJson<OwnerChannel>('/community/owner/channels/', payload)
  },
  updateChannel(id: number, payload: Record<string, unknown>): Promise<OwnerChannel> {
    return patchJson<OwnerChannel>(`/community/owner/channels/${id}/`, payload)
  },
  getAudit(): Promise<{ results: CommunityAuditRow[] }> {
    return getJson<{ results: CommunityAuditRow[] }>('/community/owner/audit/')
  },
}
