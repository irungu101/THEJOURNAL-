import { getJson, patchJson, postJson } from '../auth/apiClient'
import type {
  CreatorArticlePurchase,
  CreatorMembership,
  CreatorPaymentTransaction,
  MembershipFilters,
  MembershipPaymentInitialization,
  MembershipPaymentVerification,
  MembershipPlan,
  MembershipPlanPayload,
  MembershipPlanUpdatePayload,
  PaginatedResponse,
  PurchaseFilters,
  ReaderArticlePurchase,
  ReaderEntitlement,
  ReaderMembership,
  ReaderPaymentTransaction,
  StudioPaymentReconcileAllResult,
  StudioPaymentReverifyResult,
  TransactionFilters,
} from './membershipTypes'

interface ReaderResponse {
  id: number
  email: string
  display_name: string
  username?: string | null
}

interface MembershipPlanResponse {
  id: number
  name: string
  slug: string
  description: string
  price: string
  currency: string
  duration_days: number
  billing_interval: MembershipPlan['billingInterval']
  benefits: string[]
  is_active: boolean
  created_at: string
  updated_at: string
}

interface CreatorMembershipResponse {
  id: number
  reader: ReaderResponse
  plan: MembershipPlanResponse
  status: CreatorMembership['status']
  start_date: string
  period_start: string | null
  period_end: string | null
  cancelled_at: string | null
  is_currently_active: boolean
  transaction_reference: string | null
  created_at: string
  updated_at: string
}

interface CreatorArticlePurchaseResponse {
  id: number
  reader: ReaderResponse
  article: number
  article_slug: string
  article_title: string
  amount: string
  currency: string
  status: CreatorArticlePurchase['status']
  transaction_reference: string
  purchased_at: string | null
  created_at: string
  updated_at: string
}

interface CreatorPaymentTransactionResponse {
  id: number
  reader: ReaderResponse
  amount: string
  currency: string
  transaction_type: CreatorPaymentTransaction['transactionType']
  status: CreatorPaymentTransaction['status']
  internal_reference: string
  external_reference: string | null
  mismatch_reason?: {
    reason?: string
    expected_amount?: string
    received_amount?: string | null
    expected_currency?: string
    received_currency?: string | null
  } | null
  verify_reason_code?: string
  verify_message?: string
  last_verify_at?: string | null
  verify_attempts?: number
  confirmed_at: string | null
  refunded_at: string | null
  created_at: string
  updated_at: string
}

interface ReaderMembershipResponse {
  id: number
  plan: MembershipPlanResponse
  status: ReaderMembership['status']
  start_date: string
  period_start: string | null
  period_end: string | null
  cancelled_at: string | null
  is_currently_active: boolean
  is_complimentary?: boolean
  granted_at?: string | null
  created_at: string
  updated_at: string
}

interface ReaderArticlePurchaseResponse {
  id: number
  article: number
  article_slug: string
  article_title: string
  amount: string
  currency: string
  status: ReaderArticlePurchase['status']
  transaction_reference: string
  purchased_at: string | null
  expires_at?: string | null
  is_complimentary?: boolean
  granted_at?: string | null
  created_at: string
  updated_at: string
}

interface ReaderPaymentTransactionResponse {
  id: number
  amount: string
  currency: string
  transaction_type: ReaderPaymentTransaction['transactionType']
  status: ReaderPaymentTransaction['status']
  internal_reference: string
  related_membership_id: number | null
  related_membership_plan: MembershipPlanResponse | null
  related_purchase_id: number | null
  related_article_id: number | null
  confirmed_at: string | null
  refunded_at: string | null
  created_at: string
  updated_at: string
}

interface ReaderEntitlementResponse {
  id: number
  kind: string
  status: string
  source_membership: number | null
  source_purchase: number | null
  starts_at: string | null
  ends_at: string | null
  is_active_at: boolean
}

interface MembershipPaymentInitializationResponse {
  authorization_url: string
  reference: string
  access_code: string | null
}

interface MembershipPaymentVerificationResponse {
  status: MembershipPaymentVerification['status']
  reference: string
  transaction_type?: string
  order?: { id?: number; order_number?: string }
  membership?: {
    id: number
    status: ReaderMembership['status']
    period_start: string | null
    period_end: string | null
  }
}

interface PaginatedResponseData<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

function mapReader(reader: ReaderResponse) {
  return {
    id: reader.id,
    email: reader.email,
    displayName: reader.display_name,
    username: reader.username ?? null,
  }
}

function mapPlan(plan: MembershipPlanResponse): MembershipPlan {
  return {
    id: plan.id,
    name: plan.name,
    slug: plan.slug,
    description: plan.description,
    price: plan.price,
    currency: plan.currency,
    durationDays: plan.duration_days,
    billingInterval: plan.billing_interval,
    benefits: Array.isArray(plan.benefits)
      ? plan.benefits.filter((benefit): benefit is string => typeof benefit === 'string')
      : [],
    isActive: plan.is_active,
    createdAt: plan.created_at,
    updatedAt: plan.updated_at,
  }
}

function mapMembership(membership: CreatorMembershipResponse): CreatorMembership {
  return {
    id: membership.id,
    reader: mapReader(membership.reader),
    plan: mapPlan(membership.plan),
    status: membership.status,
    startDate: membership.start_date,
    periodStart: membership.period_start,
    periodEnd: membership.period_end,
    cancelledAt: membership.cancelled_at,
    isCurrentlyActive: membership.is_currently_active,
    transactionReference: membership.transaction_reference,
    createdAt: membership.created_at,
    updatedAt: membership.updated_at,
  }
}

function mapReaderMembership(
  membership: ReaderMembershipResponse,
): ReaderMembership {
  return {
    id: membership.id,
    plan: mapPlan(membership.plan),
    status: membership.status,
    startDate: membership.start_date,
    periodStart: membership.period_start,
    periodEnd: membership.period_end,
    cancelledAt: membership.cancelled_at,
    isCurrentlyActive: membership.is_currently_active,
    isComplimentary: Boolean(membership.is_complimentary),
    grantedAt: membership.granted_at ?? null,
    createdAt: membership.created_at,
    updatedAt: membership.updated_at,
  }
}

function mapReaderTransaction(
  transaction: ReaderPaymentTransactionResponse,
): ReaderPaymentTransaction {
  return {
    id: transaction.id,
    amount: transaction.amount,
    currency: transaction.currency,
    transactionType: transaction.transaction_type,
    status: transaction.status,
    internalReference: transaction.internal_reference,
    relatedMembershipId: transaction.related_membership_id,
    relatedMembershipPlan: transaction.related_membership_plan
      ? mapPlan(transaction.related_membership_plan)
      : null,
    relatedPurchaseId: transaction.related_purchase_id,
    relatedArticleId: transaction.related_article_id,
    confirmedAt: transaction.confirmed_at,
    refundedAt: transaction.refunded_at,
    createdAt: transaction.created_at,
    updatedAt: transaction.updated_at,
  }
}

function mapReaderPurchase(
  purchase: ReaderArticlePurchaseResponse,
): ReaderArticlePurchase {
  return {
    id: purchase.id,
    articleId: purchase.article,
    articleSlug: purchase.article_slug,
    articleTitle: purchase.article_title,
    amount: purchase.amount,
    currency: purchase.currency,
    status: purchase.status,
    transactionReference: purchase.transaction_reference,
    purchasedAt: purchase.purchased_at,
    expiresAt: purchase.expires_at ?? null,
    isComplimentary: Boolean(purchase.is_complimentary),
    grantedAt: purchase.granted_at ?? null,
    createdAt: purchase.created_at,
    updatedAt: purchase.updated_at,
  }
}

function mapReaderEntitlement(
  entitlement: ReaderEntitlementResponse,
): ReaderEntitlement {
  return {
    id: entitlement.id,
    kind: entitlement.kind,
    status: entitlement.status,
    sourceMembership: entitlement.source_membership,
    sourcePurchase: entitlement.source_purchase,
    startsAt: entitlement.starts_at,
    endsAt: entitlement.ends_at,
    isActiveAt: entitlement.is_active_at,
  }
}

function mapPurchase(purchase: CreatorArticlePurchaseResponse): CreatorArticlePurchase {
  return {
    id: purchase.id,
    reader: mapReader(purchase.reader),
    articleId: purchase.article,
    articleSlug: purchase.article_slug,
    articleTitle: purchase.article_title,
    amount: purchase.amount,
    currency: purchase.currency,
    status: purchase.status,
    transactionReference: purchase.transaction_reference,
    purchasedAt: purchase.purchased_at,
    createdAt: purchase.created_at,
    updatedAt: purchase.updated_at,
  }
}

function mapTransaction(
  transaction: CreatorPaymentTransactionResponse,
): CreatorPaymentTransaction {
  return {
    id: transaction.id,
    reader: mapReader(transaction.reader),
    amount: transaction.amount,
    currency: transaction.currency,
    transactionType: transaction.transaction_type,
    status: transaction.status,
    internalReference: transaction.internal_reference,
    externalReference: transaction.external_reference,
    mismatchReason: transaction.mismatch_reason
      ? {
          reason: transaction.mismatch_reason.reason,
          expectedAmount: transaction.mismatch_reason.expected_amount,
          receivedAmount: transaction.mismatch_reason.received_amount,
          expectedCurrency: transaction.mismatch_reason.expected_currency,
          receivedCurrency: transaction.mismatch_reason.received_currency,
        }
      : null,
    verifyReasonCode: transaction.verify_reason_code || '',
    verifyMessage: transaction.verify_message || '',
    lastVerifyAt: transaction.last_verify_at ?? null,
    verifyAttempts: transaction.verify_attempts ?? 0,
    confirmedAt: transaction.confirmed_at,
    refundedAt: transaction.refunded_at,
    createdAt: transaction.created_at,
    updatedAt: transaction.updated_at,
  }
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value))
    }
  }
  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

function mapPage<Response, Item>(
  response: PaginatedResponseData<Response>,
  mapper: (item: Response) => Item,
): PaginatedResponse<Item> {
  return {
    count: response.count,
    next: response.next,
    previous: response.previous,
    results: response.results.map(mapper),
  }
}

function toPlanPayload(payload: MembershipPlanPayload | MembershipPlanUpdatePayload) {
  return {
    ...(payload.name !== undefined && { name: payload.name }),
    ...(payload.slug !== undefined && { slug: payload.slug }),
    ...(payload.description !== undefined && { description: payload.description }),
    ...(payload.price !== undefined && { price: payload.price }),
    ...(payload.currency !== undefined && { currency: payload.currency }),
    ...(payload.billingInterval !== undefined && {
      billing_interval: payload.billingInterval,
    }),
    ...(payload.durationDays !== undefined && {
      duration_days: payload.durationDays,
    }),
    ...(payload.benefits !== undefined && { benefits: payload.benefits }),
    ...(payload.isActive !== undefined && { is_active: payload.isActive }),
  }
}

export const membershipApi = {
  async getPublicPlans(): Promise<MembershipPlan[]> {
    const plans = await getJson<MembershipPlanResponse[]>('/memberships/plans/')
    return plans.map(mapPlan)
  },

  async getReaderMemberships(
    page = 1,
  ): Promise<PaginatedResponse<ReaderMembership>> {
    const response = await getJson<PaginatedResponseData<ReaderMembershipResponse>>(
      `/memberships/me/memberships/${buildQuery({ page })}`,
    )
    return mapPage(response, mapReaderMembership)
  },

  async getReaderPurchases(
    page = 1,
  ): Promise<PaginatedResponse<ReaderArticlePurchase>> {
    const response = await getJson<PaginatedResponseData<ReaderArticlePurchaseResponse>>(
      `/memberships/me/purchases/${buildQuery({ page })}`,
    )
    return mapPage(response, mapReaderPurchase)
  },

  async getReaderTransactions(
    page = 1,
  ): Promise<PaginatedResponse<ReaderPaymentTransaction>> {
    const response = await getJson<
      PaginatedResponseData<ReaderPaymentTransactionResponse>
    >(`/memberships/me/transactions/${buildQuery({ page })}`)
    return mapPage(response, mapReaderTransaction)
  },

  async getReaderEntitlements(
    page = 1,
  ): Promise<PaginatedResponse<ReaderEntitlement>> {
    const response = await getJson<PaginatedResponseData<ReaderEntitlementResponse>>(
      `/memberships/me/entitlements/${buildQuery({ page })}`,
    )
    return mapPage(response, mapReaderEntitlement)
  },

  async initializeMembershipPayment(
    planId: number,
  ): Promise<MembershipPaymentInitialization> {
    const response = await postJson<MembershipPaymentInitializationResponse>(
      '/payments/membership/initialize/',
      { plan_id: planId },
    )
    return {
      authorizationUrl: response.authorization_url,
      reference: response.reference,
      accessCode: response.access_code,
    }
  },

  async verifyMembershipPayment(
    reference: string,
  ): Promise<MembershipPaymentVerification> {
    const response = await postJson<MembershipPaymentVerificationResponse>(
      '/payments/verify/',
      { reference },
    )
    return {
      status: response.status,
      reference: response.reference,
      ...(response.transaction_type && { transactionType: response.transaction_type }),
      ...(response.order && {
        order: { id: response.order.id, orderNumber: response.order.order_number },
      }),
      ...(response.membership && {
        membership: {
          id: response.membership.id,
          status: response.membership.status,
          periodStart: response.membership.period_start,
          periodEnd: response.membership.period_end,
        },
      }),
    }
  },

  async getCreatorPlans(): Promise<MembershipPlan[]> {
    const plans = await getJson<MembershipPlanResponse[]>('/memberships/creator/plans/')
    return plans.map(mapPlan)
  },

  async createPlan(payload: MembershipPlanPayload): Promise<MembershipPlan> {
    const plan = await postJson<MembershipPlanResponse>(
      '/memberships/creator/plans/',
      toPlanPayload(payload),
    )
    return mapPlan(plan)
  },

  async updatePlan(
    id: number,
    payload: MembershipPlanUpdatePayload,
  ): Promise<MembershipPlan> {
    const plan = await patchJson<MembershipPlanResponse>(
      `/memberships/creator/plans/${id}/`,
      toPlanPayload(payload),
    )
    return mapPlan(plan)
  },

  async getCreatorMemberships(
    filters: MembershipFilters = {},
  ): Promise<PaginatedResponse<CreatorMembership>> {
    const response = await getJson<PaginatedResponseData<CreatorMembershipResponse>>(
      `/memberships/creator/memberships/${buildQuery({
        status: filters.status,
        plan: filters.plan,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, mapMembership)
  },

  async getCreatorPurchases(
    filters: PurchaseFilters = {},
  ): Promise<PaginatedResponse<CreatorArticlePurchase>> {
    const response = await getJson<PaginatedResponseData<CreatorArticlePurchaseResponse>>(
      `/memberships/creator/purchases/${buildQuery({
        status: filters.status,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, mapPurchase)
  },

  async getCreatorTransactions(
    filters: TransactionFilters = {},
  ): Promise<PaginatedResponse<CreatorPaymentTransaction>> {
    const response = await getJson<PaginatedResponseData<CreatorPaymentTransactionResponse>>(
      `/memberships/creator/transactions/${buildQuery({
        status: filters.status,
        transaction_type: filters.transactionType,
        search: filters.search,
        date_from: filters.dateFrom,
        date_to: filters.dateTo,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, mapTransaction)
  },

  async getStudioPayments(
    filters: TransactionFilters = {},
  ): Promise<PaginatedResponse<CreatorPaymentTransaction>> {
    const response = await getJson<PaginatedResponseData<CreatorPaymentTransactionResponse>>(
      `/studio/payments/${buildQuery({
        status: filters.status,
        transaction_type: filters.transactionType,
        search: filters.search,
        date_from: filters.dateFrom,
        date_to: filters.dateTo,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, mapTransaction)
  },

  getStudioPaymentsExportUrl(filters: TransactionFilters = {}): string {
    return `/api/v1/studio/payments/export/${buildQuery({
      status: filters.status,
      transaction_type: filters.transactionType,
      search: filters.search,
      date_from: filters.dateFrom,
      date_to: filters.dateTo,
    })}`
  },

  async reverifyStudioPayment(id: number): Promise<StudioPaymentReverifyResult> {
    const response = await postJson<{
      outcome: StudioPaymentReverifyResult['outcome']
      payment: CreatorPaymentTransactionResponse
    }>(`/studio/payments/${id}/reverify/`, {})
    return {
      outcome: response.outcome,
      payment: mapTransaction(response.payment),
    }
  },

  async reconcileAllStudioPayments(): Promise<StudioPaymentReconcileAllResult> {
    const response = await postJson<{
      checked: number
      completed: number
      still_pending: number
      failed: number
      unavailable: number
      summary: string
      unordered_reasons?: Array<{ reference: string; reason_code: string }>
    }>('/studio/payments/reconcile-all/', {})
    return {
      checked: response.checked,
      completed: response.completed,
      stillPending: response.still_pending,
      failed: response.failed,
      unavailable: response.unavailable,
      summary: response.summary,
      unresolvedReasons: (response.unordered_reasons ?? []).map((item) => ({
        reference: item.reference,
        reasonCode: item.reason_code,
      })),
    }
  },

  async resolveStudioPayment(
    id: number,
    reason: string,
  ): Promise<StudioPaymentReverifyResult> {
    const response = await postJson<{
      outcome: StudioPaymentReverifyResult['outcome']
      payment: CreatorPaymentTransactionResponse
    }>(`/studio/payments/${id}/resolve/`, { reason })
    return {
      outcome: response.outcome,
      payment: mapTransaction(response.payment),
    }
  },
}
