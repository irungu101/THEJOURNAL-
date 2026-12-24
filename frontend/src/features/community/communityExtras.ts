import { getJson, patchJson, postForm, postJson } from '../auth/apiClient'

export interface CommunityAppearance {
  background_color: string
  background_image_url: string
  overlay_opacity: number
  background_position: 'TOP' | 'CENTER' | 'BOTTOM'
  message_style: 'BUBBLE' | 'MINIMAL'
}

export interface CommunityThemeSettings {
  name: string
  tagline: string
  welcome_message: string
  emoji: string
  theme_preset: string
  theme: { accent: string; background: string; surface: string; text: string }
  appearance?: Partial<CommunityAppearance> | null
}

export const DEFAULT_APPEARANCE: CommunityAppearance = {
  background_color: '',
  background_image_url: '',
  overlay_opacity: 55,
  background_position: 'CENTER',
  message_style: 'BUBBLE',
}

export function resolveAppearance(appearance?: Partial<CommunityAppearance> | null): CommunityAppearance {
  const opacity = Number(appearance?.overlay_opacity)
  return {
    background_color: appearance?.background_color || '',
    background_image_url: appearance?.background_image_url || '',
    overlay_opacity: Number.isFinite(opacity) ? Math.min(100, Math.max(0, opacity)) : 55,
    background_position:
      appearance?.background_position === 'TOP' || appearance?.background_position === 'BOTTOM'
        ? appearance.background_position
        : 'CENTER',
    message_style: appearance?.message_style === 'MINIMAL' ? 'MINIMAL' : 'BUBBLE',
  }
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0.7
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(clean.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

/** A readable scrim that matches the active light or dark chat theme. */
export function overlayColor(background: string, opacityPercent: number): string {
  const alpha = Math.min(100, Math.max(0, opacityPercent)) / 100
  const light = hexLuminance(background) > 0.45
  return light ? `rgba(248, 245, 240, ${alpha})` : `rgba(14, 9, 20, ${alpha})`
}

export function backgroundPositionCss(position: CommunityAppearance['background_position']): string {
  if (position === 'TOP') return 'center top'
  if (position === 'BOTTOM') return 'center bottom'
  return 'center center'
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
  async updateSettings(payload: Record<string, unknown>): Promise<CommunityThemeSettings> {
    return patchJson<CommunityThemeSettings>('/community/settings/', payload)
  },
  async uploadBackgroundImage(file: File): Promise<{ url: string }> {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('kind', 'community')
    return postForm<{ url: string }>('/studio/uploads/image/', formData)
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
