import { getJson, postJson } from '../auth/apiClient'

export interface CommunityStatus {
  isMember: boolean
  isManager: boolean
  lockReason: '' | 'no_pass' | 'expired' | 'removed' | 'muted'
  passExpiresAt: string | null
  passIsComplimentary: boolean
  guidelinesAccepted: boolean
  muted: boolean
  mutedUntil: string | null
  removed: boolean
}

export interface CommunityChannel {
  id: number
  slug: string
  name: string
  kind: 'announcements' | 'general' | 'direct'
  ownerOnlyPost: boolean
  unreadCount: number
}

export interface CommunityAuthor {
  id: number
  username?: string
  email?: string
  display_name: string
  is_creator: boolean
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
  memberEmail: string
  memberName: string
  lastMessage: string
  unreadCount: number
}

export interface CommunityOwnerMember {
  userId: number
  email: string
  displayName: string
  passExpiresAt: string | null
  muted: boolean
  removed: boolean
}

export interface CommunityOwnerStats {
  activeMembers: number
  messagesThisWeek: number
  reportsOpen: number
  newMembersThisWeek: number
}

interface StatusResponse {
  is_member: boolean
  is_manager: boolean
  lock_reason: CommunityStatus['lockReason']
  pass_expires_at: string | null
  pass_is_complimentary: boolean
  guidelines_accepted: boolean
  muted: boolean
  muted_until: string | null
  removed: boolean
}

interface ChannelResponse {
  id: number
  slug: string
  name: string
  kind: CommunityChannel['kind']
  owner_only_post: boolean
  unread_count: number
}

export const REACTION_EMOJIS = ['👍', '❤️', '👏', '😂'] as const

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
      guidelinesAccepted: raw.guidelines_accepted,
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
      ownerOnlyPost: channel.owner_only_post,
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

  async acceptGuidelines(): Promise<void> {
    await postJson('/community/guidelines/accept/', {})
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

  async getOwnerInbox(): Promise<CommunityInboxItem[]> {
    const raw = await getJson<{
      results: Array<{
        channel_slug: string
        member_email: string
        member_name?: string
        last_message: string
        unread_count: number
      }>
    }>('/community/owner/inbox/')
    return raw.results.map((item) => ({
      channelSlug: item.channel_slug,
      memberEmail: item.member_email,
      memberName: item.member_name || item.member_email,
      lastMessage: item.last_message,
      unreadCount: item.unread_count,
    }))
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
        email: string
        display_name: string
        pass_expires_at: string | null
        muted: boolean
        removed: boolean
      }>
    }>(`/community/owner/members/${query}`)
    return raw.results.map((item) => ({
      userId: item.user_id,
      email: item.email,
      displayName: item.display_name || item.email,
      passExpiresAt: item.pass_expires_at,
      muted: item.muted,
      removed: item.removed,
    }))
  },

  async getOwnerStats(): Promise<CommunityOwnerStats> {
    const raw = await getJson<{
      active_members: number
      messages_this_week: number
      reports_open: number
      new_members_this_week: number
    }>('/community/owner/stats/')
    return {
      activeMembers: raw.active_members,
      messagesThisWeek: raw.messages_this_week,
      reportsOpen: raw.reports_open,
      newMembersThisWeek: raw.new_members_this_week,
    }
  },
}
