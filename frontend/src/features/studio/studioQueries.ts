import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { studioApi } from './studioApi'
import type {
  StudioCommentStatus,
  StudioNewsletterDraftPayload,
  StudioNewsletterSubscriberStatus,
  StudioReaderFilters,
} from './studioTypes'

function requireReaderId(id: number | undefined): number {
  if (id === undefined) throw new Error('A reader ID is required.')
  return id
}

export const studioQueryKeys = {
  dashboard: ['studio', 'dashboard'] as const,
  readers: (filters: StudioReaderFilters) =>
    ['studio', 'readers', filters] as const,
  reader: (id: number) => ['studio', 'reader', id] as const,
  readerMemberships: (id: number, page: number) =>
    ['studio', 'reader', id, 'memberships', page] as const,
  readerPurchases: (id: number, page: number) =>
    ['studio', 'reader', id, 'purchases', page] as const,
  readerTransactions: (id: number, page: number) =>
    ['studio', 'reader', id, 'transactions', page] as const,
  readerEntitlements: (id: number, page: number) =>
    ['studio', 'reader', id, 'entitlements', page] as const,
  communityComments: (filters: {
    status?: StudioCommentStatus | ''
    search?: string
    page?: number
  }) => ['studio', 'community', 'comments', filters] as const,
  communityCommentsAll: ['studio', 'community', 'comments'] as const,
  newsletterDrafts: (status: 'DRAFT' | 'ARCHIVED' | '') =>
    ['studio', 'newsletter', 'drafts', status] as const,
  newsletterDraftsAll: ['studio', 'newsletter', 'drafts'] as const,
  newsletterSubscribers: (status: StudioNewsletterSubscriberStatus, page: number) =>
    ['studio', 'newsletter', 'subscribers', status, page] as const,
  newsletterSubscribersAll: ['studio', 'newsletter', 'subscribers'] as const,
  newsletterCampaigns: ['studio', 'newsletter', 'campaigns'] as const,
}

export function useStudioDashboard() {
  return useQuery({
    queryKey: studioQueryKeys.dashboard,
    queryFn: studioApi.getDashboard,
  })
}

export function useStudioReaders(filters: StudioReaderFilters) {
  return useQuery({
    queryKey: studioQueryKeys.readers(filters),
    queryFn: () => studioApi.getReaders(filters),
  })
}

export function useStudioReader(id: number | undefined) {
  return useQuery({
    queryKey: id
      ? studioQueryKeys.reader(id)
      : ['studio', 'reader', 'invalid'],
    queryFn: () => studioApi.getReader(requireReaderId(id)),
    enabled: id !== undefined,
  })
}

export function useStudioReaderMemberships(
  id: number | undefined,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: id
      ? studioQueryKeys.readerMemberships(id, page)
      : ['studio', 'reader', 'invalid', 'memberships', page],
    queryFn: () => studioApi.getReaderMemberships(requireReaderId(id), page),
    enabled: id !== undefined && enabled,
  })
}

export function useStudioReaderPurchases(
  id: number | undefined,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: id
      ? studioQueryKeys.readerPurchases(id, page)
      : ['studio', 'reader', 'invalid', 'purchases', page],
    queryFn: () => studioApi.getReaderPurchases(requireReaderId(id), page),
    enabled: id !== undefined && enabled,
  })
}

export function useStudioReaderTransactions(
  id: number | undefined,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: id
      ? studioQueryKeys.readerTransactions(id, page)
      : ['studio', 'reader', 'invalid', 'transactions', page],
    queryFn: () => studioApi.getReaderTransactions(requireReaderId(id), page),
    enabled: id !== undefined && enabled,
  })
}

export function useStudioReaderEntitlements(
  id: number | undefined,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: id
      ? studioQueryKeys.readerEntitlements(id, page)
      : ['studio', 'reader', 'invalid', 'entitlements', page],
    queryFn: () => studioApi.getReaderEntitlements(requireReaderId(id), page),
    enabled: id !== undefined && enabled,
  })
}

export function useStudioCommunityComments(filters: {
  status?: StudioCommentStatus | ''
  search?: string
  page?: number
}) {
  return useQuery({
    queryKey: studioQueryKeys.communityComments(filters),
    queryFn: () => studioApi.getCommunityComments(filters),
  })
}

export function useModerateStudioCommunityComment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      status,
      moderationNote,
    }: {
      id: number
      status: StudioCommentStatus
      moderationNote?: string
    }) => studioApi.moderateCommunityComment(id, status, moderationNote),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: studioQueryKeys.communityCommentsAll,
        }),
        queryClient.invalidateQueries({
          queryKey: studioQueryKeys.dashboard,
        }),
      ]),
  })
}

export function useStudioNewsletterDrafts(
  status: 'DRAFT' | 'ARCHIVED' | '' = '',
) {
  return useQuery({
    queryKey: studioQueryKeys.newsletterDrafts(status),
    queryFn: () => studioApi.getNewsletterDrafts(status),
  })
}

export function useCreateStudioNewsletterDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: StudioNewsletterDraftPayload) =>
      studioApi.createNewsletterDraft(payload),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: studioQueryKeys.newsletterDraftsAll,
      }),
  })
}

export function useUpdateStudioNewsletterDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: Partial<StudioNewsletterDraftPayload>
    }) => studioApi.updateNewsletterDraft(id, payload),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: studioQueryKeys.newsletterDraftsAll,
      }),
  })
}

export function useStudioNewsletterSubscribers(
  status: StudioNewsletterSubscriberStatus = '',
  page = 1,
) {
  return useQuery({
    queryKey: studioQueryKeys.newsletterSubscribers(status, page),
    queryFn: () => studioApi.getNewsletterSubscribers(status, page),
  })
}

export function useAddStudioNewsletterSubscriber() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (email: string) => studioApi.addNewsletterSubscriber(email),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: studioQueryKeys.newsletterSubscribersAll,
      }),
  })
}

export function useRemoveStudioNewsletterSubscriber() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => studioApi.removeNewsletterSubscriber(id),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: studioQueryKeys.newsletterSubscribersAll,
      }),
  })
}

export function useStudioNewsletterCampaigns() {
  return useQuery({
    queryKey: studioQueryKeys.newsletterCampaigns,
    queryFn: studioApi.getNewsletterCampaigns,
  })
}

export function useSendStudioNewsletterDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (draftId: number) => studioApi.sendNewsletterDraft(draftId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: studioQueryKeys.newsletterCampaigns,
        }),
        queryClient.invalidateQueries({
          queryKey: studioQueryKeys.newsletterDraftsAll,
        }),
      ]),
  })
}
