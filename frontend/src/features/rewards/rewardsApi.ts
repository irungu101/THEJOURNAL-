import { getJson, patchJson, postJson } from '../auth/apiClient'

export type RewardStatus = 'ACTIVE' | 'USED_UP' | 'EXPIRED' | 'REVOKED'

export interface OwnerReaderRow {
  user_id: number
  username: string
  display_name: string
  email: string
  rewarded: boolean
  last_reward_date: string | null
  last_reward_kind: 'PASS' | 'ARTICLES' | 'CREDITS' | null
  last_reward_label: string
  days_since_last_reward: number | null
  recent_reward: boolean
  is_member: boolean
  messages: number
  articles_bought: number
  total_spent: string
  member_since: string
}

export type OwnerReaderFilter = 'all' | 'not_rewarded' | 'rewarded' | 'members_only'

export interface RewardHistoryItem {
  id: number
  kind: 'PASS' | 'ARTICLES' | 'CREDITS'
  status?: RewardStatus
  pass_days: number | null
  plan: string | null
  articles: string[]
  credits_granted: number
  credits_remaining: number
  expires_at: string | null
  note: string
  created_at: string
  revoked_at: string | null
}

export interface MyRewards {
  pass_days_granted: number
  active_pass_expires_at: string | null
  active_pass_complimentary: boolean
  credit_balance: number
  credit_expires_at: string | null
  history: RewardHistoryItem[]
  credit_uses: Array<{ article_title: string; article_slug: string; used_at: string }>
}

export interface GiftCodeRow {
  id: number
  code: string
  kind: 'PASS' | 'CREDITS'
  plan: string | null
  pass_days: number | null
  credits: number
  max_uses: number
  used_count: number
  expires_at: string | null
  label: string
  is_active: boolean
}

export interface TopMember {
  user_id: number
  username?: string
  display_name: string
  email: string
  messages: number
  reactions_received: number
  articles_bought: number
  total_spent: string
  member_since: string
  last_reward_date: string | null
}

export const rewardsApi = {
  myRewards(): Promise<MyRewards> {
    return getJson<MyRewards>('/rewards/me/')
  },
  redeemGiftCode(code: string): Promise<{ detail: string; kind: string; pass_days: number | null; credits: number }> {
    return postJson('/rewards/redeem/', { code })
  },
  useCredit(articleId: number): Promise<{ unlocked: boolean; detail: string }> {
    return postJson('/rewards/credits/use/', { article_id: articleId })
  },
  ownerGrants(): Promise<{ results: Array<Record<string, unknown>> }> {
    return getJson('/rewards/owner/grants/')
  },
  ownerReaders(
    filter: OwnerReaderFilter = 'all',
    search = '',
  ): Promise<{ results: OwnerReaderRow[]; count: number }> {
    const query = new URLSearchParams()
    if (filter && filter !== 'all') query.set('filter', filter)
    if (search.trim()) query.set('search', search.trim())
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return getJson(`/rewards/owner/readers/${suffix}`)
  },
  grantReward(payload: Record<string, unknown>): Promise<{ results: Array<Record<string, unknown>> }> {
    return postJson('/rewards/owner/grants/', payload)
  },
  revokeGrant(id: number): Promise<Record<string, unknown>> {
    return postJson(`/rewards/owner/grants/${id}/revoke/`, {})
  },
  ownerGiftCodes(): Promise<{ results: GiftCodeRow[] }> {
    return getJson('/rewards/owner/gift-codes/')
  },
  createGiftCode(payload: Record<string, unknown>): Promise<GiftCodeRow> {
    return postJson('/rewards/owner/gift-codes/', payload)
  },
  updateGiftCode(id: number, payload: Record<string, unknown>): Promise<{ is_active: boolean }> {
    return patchJson(`/rewards/owner/gift-codes/${id}/`, payload)
  },
  topMembers(period: 'month' | '30d' | 'all'): Promise<{ results: TopMember[] }> {
    return getJson(`/rewards/owner/top-members/?period=${period}`)
  },
}
