import { getJson, postJson } from '../auth/apiClient'

export interface CommunityStatus {
  isMember: boolean
  isManager: boolean
  lockReason: '' | 'no_pass' | 'expired' | 'removed' | 'muted'
  passExpiresAt: string | null
  passIsComplimentary: boolean
  muted: boolean
  mutedUntil: string | null
  removed: boolean
}

export interface CommunityChannel {
  id: number
  slug: string
  name: string
  kind: 'announcements' | 'general' | 'direct'
  emoji?: string
  description?: string
  ownerOnlyPost: boolean
  displayOrder?: number
  isArchived?: boolean
  unreadCount: number
}

export interface CommunityAuthor {
  id: number
  username?: string
  email?: string
  display_name: string
  is_creator: boolean
  is_moderator?: boolean
}

export interface CommunityReaction {
  emoji: string
  count: number
  reacted: boolean
}

export interface CommunityMessage {
  id: number
  channel: number
  author: CommunityAuthor | null
  body: string
  reply_to: number | null
  reply_to_body: string | null
  pinned: boolean
  is_pinned: boolean
  deleted_at: string | null
  reactions: CommunityReaction[]
  is_own: boolean
  created_at: string
  // Client-only optimistic state
  pending?: boolean
  failed?: boolean
}

export interface CommunityMessagePage {
  results: CommunityMessage[]
  pinned: CommunityMessage[]
  count: number
  has_more: boolean
}

export interface CommunityReportItem {
  id: number
  messageId: number
  body: string
  reporter: string
  reason: string
  createdAt: string
}

export interface CommunityInboxItem {
  channelSlug: string
  memberId: number | null
  memberUsername: string
  memberName: string
  lastMessage: string
  lastMessageAt: string | null
  unreadCount: number
  resolved: boolean
}

export interface CommunityOwnerMember {
  userId: number
  username: string | null
  displayName: string
  passExpiresAt: string | null
  muted: boolean
  removed: boolean
}

interface StatusResponse {
  is_member: boolean
  is_manager: boolean
  lock_reason: CommunityStatus['lockReason']
  pass_expires_at: string | null
  pass_is_complimentary: boolean
  muted: boolean
  muted_until: string | null
  removed: boolean
}

interface ChannelResponse {
  id: number
  slug: string
  name: string
  kind: CommunityChannel['kind']
  emoji?: string
  description?: string
  owner_only_post: boolean
  display_order?: number
  is_archived?: boolean
  unread_count: number
}

export const REACTION_EMOJIS = ['❤️', '👍', '👏', '😂'] as const

function mapMessage(raw: Omit<CommunityMessage, 'is_pinned'> & { is_pinned?: boolean }): CommunityMessage {
  return {
    ...raw,
    pinned: raw.pinned ?? raw.is_pinned ?? false,
    is_pinned: raw.is_pinned ?? raw.pinned ?? false,
    reactions: Array.isArray(raw.reactions) ? raw.reactions : [],
  }
}

export const communityApi = {
  async getStatus(): Promise<CommunityStatus> {
    const raw = await getJson<StatusResponse>('/community/status/')
    return {
      isMember: raw.is_member,
      isManager: raw.is_manager,
      lockReason: raw.lock_reason || '',
      passExpiresAt: raw.pass_expires_at,
      passIsComplimentary: raw.pass_is_complimentary,
      muted: raw.muted,
      mutedUntil: raw.muted_until,
      removed: raw.removed,
    }
  },

  async getChannels(): Promise<CommunityChannel[]> {
    const raw = await getJson<{ results: ChannelResponse[] }>('/community/channels/')
    return raw.results.map((channel) => ({
      id: channel.id,
      slug: channel.slug,
      name: channel.name,
      kind: channel.kind,
      emoji: channel.emoji ?? '',
      description: channel.description ?? '',
      ownerOnlyPost: channel.owner_only_post,
      displayOrder: channel.display_order ?? 0,
      isArchived: Boolean(channel.is_archived),
      unreadCount: channel.unread_count,
    }))
  },

  async getMessages(
    slug: string,
    params: { after?: number; before?: number } = {},
  ): Promise<CommunityMessagePage> {
    const query = new URLSearchParams()
    if (params.after !== undefined) query.set('after', String(params.after))
    if (params.before !== undefined) query.set('before', String(params.before))
    const suffix = query.toString() ? `?${query.toString()}` : ''
    const raw = await getJson<{
      results: CommunityMessage[]
      pinned?: CommunityMessage[]
      count: number
      has_more?: boolean
    }>(`/community/channels/${encodeURIComponent(slug)}/messages/${suffix}`)
    return {
      results: raw.results.map(mapMessage),
      pinned: (raw.pinned ?? []).map(mapMessage),
      count: raw.count,
      has_more: Boolean(raw.has_more),
    }
  },

  async sendMessage(
    slug: string,
    body: string,
    replyTo?: number | null,
    mentions?: number[],
  ): Promise<CommunityMessage> {
    const raw = await postJson<CommunityMessage>(
      `/community/channels/${encodeURIComponent(slug)}/messages/`,
      {
        body,
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(mentions && mentions.length ? { mentions } : {}),
      },
    )
    return mapMessage(raw)
  },

  async markRead(slug: string, lastMessageId?: number): Promise<void> {
    await postJson(
      `/community/channels/${encodeURIComponent(slug)}/read/`,
      lastMessageId ? { last_message_id: lastMessageId } : {},
    )
  },

  async toggleReaction(messageId: number, emoji: string): Promise<void> {
    await postJson(`/community/messages/${messageId}/reactions/`, { emoji })
  },

  async reportMessage(messageId: number, reason: string): Promise<void> {
    await postJson(`/community/messages/${messageId}/report/`, { reason })
  },

  async deleteMessage(messageId: number): Promise<void> {
    await postJson(`/community/messages/${messageId}/delete/`, {})
  },

  async moderate(
    action: 'pin' | 'unpin' | 'delete',
    messageId: number,
  ): Promise<void> {
    await postJson(`/community/moderate/${action}/${messageId}/`, {})
  },

  async moderateUser(
    action: 'mute' | 'remove' | 'readmit',
    userId: number,
    minutes = 60,
  ): Promise<void> {
    await postJson(`/community/moderate/${action}/user/${userId}/`, { minutes })
  },

  async getOwnerInbox(search = ''): Promise<CommunityInboxItem[]> {
    const query = search ? `?search=${encodeURIComponent(search)}` : ''
    const raw = await getJson<{
      results: Array<{
        channel_slug: string
        member_id?: number | null
        member_username?: string
        member_name?: string
        last_message: string
        last_message_at?: string | null
        unread_count: number
        resolved?: boolean
      }>
    }>(`/community/owner/inbox/${query}`)
    return raw.results.map((item) => ({
      channelSlug: item.channel_slug,
      memberId: item.member_id ?? null,
      memberUsername: item.member_username || '',
      memberName: item.member_name || item.member_username || 'Reader',
      lastMessage: item.last_message,
      lastMessageAt: item.last_message_at || null,
      unreadCount: item.unread_count,
      resolved: Boolean(item.resolved),
    }))
  },

  async resolveInboxThread(slug: string): Promise<boolean> {
    const raw = await postJson<{ resolved: boolean }>(
      `/community/owner/inbox/${encodeURIComponent(slug)}/resolve/`,
      {},
    )
    return raw.resolved
  },

  async markInboxUnread(slug: string): Promise<number> {
    const raw = await postJson<{ unread_count: number }>(
      `/community/owner/inbox/${encodeURIComponent(slug)}/unread/`,
      {},
    )
    return raw.unread_count
  },

  async getOwnerReports(): Promise<CommunityReportItem[]> {
    const raw = await getJson<{
      results: Array<{
        id: number
        message_id: number
        body: string
        reporter: string
        reason: string
        created_at: string
      }>
    }>('/community/owner/reports/')
    return raw.results.map((item) => ({
      id: item.id,
      messageId: item.message_id,
      body: item.body,
      reporter: item.reporter,
      reason: item.reason,
      createdAt: item.created_at,
    }))
  },

  async resolveReport(reportId: number, action: 'dismiss' | 'act'): Promise<void> {
    await postJson(`/community/owner/reports/${reportId}/`, { action })
  },

  async getOwnerMembers(search = ''): Promise<CommunityOwnerMember[]> {
    const query = search ? `?search=${encodeURIComponent(search)}` : ''
    const raw = await getJson<{
      results: Array<{
        user_id: number
        username?: string | null
        display_name: string
        pass_expires_at: string | null
        muted: boolean
        removed: boolean
      }>
    }>(`/community/owner/members/${query}`)
    return raw.results.map((item) => ({
      userId: item.user_id,
      username: item.username ?? null,
      displayName: item.display_name || item.username || 'Reader',
      passExpiresAt: item.pass_expires_at,
      muted: item.muted,
      removed: item.removed,
    }))
  },
}
