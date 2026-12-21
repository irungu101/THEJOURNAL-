import { getJson, patchJson, postJson } from '../auth/apiClient'

export interface CommunityThemeSettings {
  name: string
  tagline: string
  welcome_message: string
  banner_image_url: string
  emoji: string
  theme_preset: string
  custom_accent: string
  theme: { accent: string; background: string; surface: string; text: string }
}

export interface CommunityPollOption {
  id: number
  text: string
  votes?: number
}

export interface CommunityPoll {
  id: number
  channel: number
  question: string
  closes_at: string | null
  closed: boolean
  has_voted: boolean
  voted_option_id: number | null
  show_results: boolean
  total_votes: number | null
  options: CommunityPollOption[]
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
  slow_mode_seconds: number
  display_order: number
  is_archived: boolean
}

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
  getPolls(slug: string): Promise<{ results: CommunityPoll[] }> {
    return getJson<{ results: CommunityPoll[] }>(`/community/channels/${encodeURIComponent(slug)}/polls/`)
  },
  votePoll(pollId: number, optionId: number): Promise<CommunityPoll> {
    return postJson<CommunityPoll>(`/community/polls/${pollId}/vote/`, { option_id: optionId })
  },
  createPoll(
    slug: string,
    payload: { question: string; options: string[]; closes_at?: string },
  ): Promise<CommunityPoll> {
    return postJson<CommunityPoll>(`/community/channels/${encodeURIComponent(slug)}/polls/`, payload)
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
