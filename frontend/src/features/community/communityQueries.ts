import { useQuery } from '@tanstack/react-query'
import { communityApi } from './communityApi'

export const communityQueryKeys = {
  status: ['community', 'status'] as const,
  channels: ['community', 'channels'] as const,
  messages: (slug: string) => ['community', 'messages', slug] as const,
}

export function useCommunityStatus(enabled = true) {
  return useQuery({
    queryKey: communityQueryKeys.status,
    queryFn: communityApi.getStatus,
    enabled,
    retry: false,
  })
}

export function useCommunityChannels(enabled = true) {
  return useQuery({
    queryKey: communityQueryKeys.channels,
    queryFn: communityApi.getChannels,
    enabled,
    retry: false,
  })
}

export function useCommunityUnreadTotal(enabled = true) {
  const query = useCommunityChannels(enabled)
  const total = (query.data ?? []).reduce((sum, channel) => sum + channel.unreadCount, 0)
  return { ...query, total }
}
