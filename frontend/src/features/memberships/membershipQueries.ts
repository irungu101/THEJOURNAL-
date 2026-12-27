import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { membershipApi } from './membershipApi'
import type {
  MembershipFilters,
  MembershipPlanPayload,
  MembershipPlanUpdatePayload,
  PaginatedResponse,
  PurchaseFilters,
  ReaderMembership,
  ReaderPaymentTransaction,
  ReaderEntitlement,
  MembershipPaymentVerification,
  TransactionFilters,
  ReaderArticlePurchase,
  StudioPaymentReconcileAllResult,
  StudioPaymentReverifyResult,
  CreatorPaymentTransaction,
} from './membershipTypes'

export const membershipQueryKeys = {
  creatorPlans: ['creator', 'membership-plans'] as const,
  publicPlans: ['public-membership-plans'] as const,
  reader: (userId: number) => ['reader', userId] as const,
  readerMemberships: (userId: number, page = 1) =>
    ['reader', userId, 'memberships', page] as const,
  readerPurchases: (userId: number, page = 1) =>
    ['reader', userId, 'purchases', page] as const,
  readerTransactions: (userId: number, page = 1) =>
    ['reader', userId, 'transactions', page] as const,
  readerEntitlements: (userId: number, page = 1) =>
    ['reader', userId, 'entitlements', page] as const,
  creatorMembershipsAll: ['creator', 'memberships'] as const,
  creatorMemberships: (filters: MembershipFilters = {}) =>
    ['creator', 'memberships', filters] as const,
  creatorPurchases: (filters: PurchaseFilters = {}) =>
    ['creator', 'purchases', filters] as const,
  creatorTransactions: (filters: TransactionFilters = {}) =>
    ['creator', 'transactions', filters] as const,
  studioPayments: (filters: TransactionFilters = {}) =>
    ['studio', 'payments', filters] as const,
}

export function usePublicMembershipPlans() {
  return useQuery({
    queryKey: membershipQueryKeys.publicPlans,
    queryFn: membershipApi.getPublicPlans,
  })
}

export function useReaderMemberships(
  userId: number | undefined,
  page = 1,
  enabled = true,
) {
  return useQuery<PaginatedResponse<ReaderMembership>>({
    queryKey: userId
      ? membershipQueryKeys.readerMemberships(userId, page)
      : ['reader', 'anonymous', 'memberships', page],
    queryFn: () => membershipApi.getReaderMemberships(page),
    enabled: userId !== undefined && enabled,
  })
}

export function useReaderTransactions(
  userId: number | undefined,
  page = 1,
  enabled = true,
) {
  return useQuery<PaginatedResponse<ReaderPaymentTransaction>>({
    queryKey: userId
      ? membershipQueryKeys.readerTransactions(userId, page)
      : ['reader', 'anonymous', 'transactions', page],
    queryFn: () => membershipApi.getReaderTransactions(page),
    enabled: userId !== undefined && enabled,
  })
}

export function useReaderPurchases(
  userId: number | undefined,
  page = 1,
  enabled = true,
) {
  return useQuery<PaginatedResponse<ReaderArticlePurchase>>({
    queryKey: userId
      ? membershipQueryKeys.readerPurchases(userId, page)
      : ['reader', 'anonymous', 'purchases', page],
    queryFn: () => membershipApi.getReaderPurchases(page),
    enabled: userId !== undefined && enabled,
  })
}

export function useReaderEntitlements(
  userId: number | undefined,
  page = 1,
  enabled = true,
) {
  return useQuery<PaginatedResponse<ReaderEntitlement>>({
    queryKey: userId
      ? membershipQueryKeys.readerEntitlements(userId, page)
      : ['reader', 'anonymous', 'entitlements', page],
    queryFn: () => membershipApi.getReaderEntitlements(page),
    enabled: userId !== undefined && enabled,
  })
}

export function useInitializeMembershipPayment() {
  return useMutation({
    mutationFn: (planId: number) =>
      membershipApi.initializeMembershipPayment(planId),
  })
}

export function useVerifyMembershipPayment(userId: number | undefined) {
  const queryClient = useQueryClient()
  return useMutation<MembershipPaymentVerification, Error, string>({
    mutationFn: (reference) =>
      membershipApi.verifyMembershipPayment(reference),
    onSettled: async () => {
      if (userId !== undefined) {
        await queryClient.invalidateQueries({
          queryKey: membershipQueryKeys.reader(userId),
        })
      }
    },
  })
}

export function useCreatorPlans(enabled = true) {
  return useQuery({
    queryKey: membershipQueryKeys.creatorPlans,
    queryFn: membershipApi.getCreatorPlans,
    enabled,
  })
}

export function useCreatorMemberships(
  filters: MembershipFilters = {},
  enabled = true,
) {
  return useQuery({
    queryKey: membershipQueryKeys.creatorMemberships(filters),
    queryFn: () => membershipApi.getCreatorMemberships(filters),
    enabled,
  })
}

export function useCreatorPurchases(
  filters: PurchaseFilters = {},
  enabled = true,
) {
  return useQuery({
    queryKey: membershipQueryKeys.creatorPurchases(filters),
    queryFn: () => membershipApi.getCreatorPurchases(filters),
    enabled,
  })
}

export function useCreatorTransactions(
  filters: TransactionFilters = {},
  enabled = true,
) {
  return useQuery({
    queryKey: membershipQueryKeys.creatorTransactions(filters),
    queryFn: () => membershipApi.getCreatorTransactions(filters),
    enabled,
  })
}

export function useStudioPayments(
  filters: TransactionFilters = {},
  enabled = true,
) {
  return useQuery({
    queryKey: membershipQueryKeys.studioPayments(filters),
    queryFn: () => membershipApi.getStudioPayments(filters),
    enabled,
  })
}

export function useReverifyStudioPayment() {
  const queryClient = useQueryClient()
  return useMutation<StudioPaymentReverifyResult, Error, number>({
    mutationFn: (id) => membershipApi.reverifyStudioPayment(id),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'payments'] }),
        queryClient.invalidateQueries({ queryKey: ['creator'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'finance'] }),
      ])
    },
  })
}

export function useReconcileAllStudioPayments() {
  const queryClient = useQueryClient()
  return useMutation<StudioPaymentReconcileAllResult, Error, void>({
    mutationFn: () => membershipApi.reconcileAllStudioPayments(),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'payments'] }),
        queryClient.invalidateQueries({ queryKey: ['creator'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'finance'] }),
      ])
    },
  })
}

export function useResolveStudioPayment() {
  const queryClient = useQueryClient()
  return useMutation<StudioPaymentReverifyResult, Error, { id: number; reason: string }>({
    mutationFn: ({ id, reason }) => membershipApi.resolveStudioPayment(id, reason),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'payments'] }),
        queryClient.invalidateQueries({ queryKey: ['creator'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'finance'] }),
      ])
    },
  })
}

export type { CreatorPaymentTransaction }

function invalidatePlanQueries(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: membershipQueryKeys.creatorPlans }),
    queryClient.invalidateQueries({ queryKey: membershipQueryKeys.publicPlans }),
    queryClient.invalidateQueries({ queryKey: membershipQueryKeys.creatorMembershipsAll }),
  ])
}

export function useCreateMembershipPlan() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: MembershipPlanPayload) =>
      membershipApi.createPlan(payload),
    onSuccess: () => invalidatePlanQueries(queryClient),
  })
}

export function useUpdateMembershipPlan() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: MembershipPlanUpdatePayload
    }) => membershipApi.updatePlan(id, payload),
    onSuccess: () => invalidatePlanQueries(queryClient),
  })
}
