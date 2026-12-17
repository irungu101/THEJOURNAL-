import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { promotionApi } from './promotionApi'
import type {
  PromotionFilters,
  PromotionPayload,
  PromotionPlacement,
} from './promotionTypes'

export const promotionQueryKeys = {
  creatorAll: ['creator', 'promotions'] as const,
  creator: (filters: PromotionFilters = {}) =>
    ['creator', 'promotions', filters] as const,
  publicAll: ['public', 'promotions'] as const,
  public: (placement: PromotionPlacement, page: number) =>
    ['public', 'promotions', placement, page] as const,
}

export function useCreatorPromotions(filters: PromotionFilters = {}) {
  return useQuery({
    queryKey: promotionQueryKeys.creator(filters),
    queryFn: () => promotionApi.getCreatorPromotions(filters),
  })
}

export function usePublicPromotions(
  placement: PromotionPlacement,
  enabled = true,
  page = 1,
) {
  return useQuery({
    queryKey: promotionQueryKeys.public(placement, page),
    queryFn: () => promotionApi.getPublicPromotions(placement, page),
    enabled,
  })
}

function invalidatePromotions(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: promotionQueryKeys.creatorAll }),
    queryClient.invalidateQueries({ queryKey: promotionQueryKeys.publicAll }),
  ])
}

export function useCreatePromotion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: PromotionPayload) =>
      promotionApi.createPromotion(payload),
    onSuccess: () => invalidatePromotions(queryClient),
  })
}

export function useUpdatePromotion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: Partial<PromotionPayload>
    }) => promotionApi.updatePromotion(id, payload),
    onSuccess: () => invalidatePromotions(queryClient),
  })
}
