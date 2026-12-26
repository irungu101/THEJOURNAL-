export type MembershipStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'FAILED'

export type ArticlePurchaseStatus =
  | 'PENDING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'REFUNDED'

export type PaymentTransactionStatus =
  | 'PENDING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'ABANDONED'
  | 'MISMATCH'
  | 'REFUNDED'

export type PaymentTransactionType =
  | 'MEMBERSHIP_PURCHASE'
  | 'ARTICLE_PURCHASE'
  | 'PRODUCT_PURCHASE'
  | 'EVENT_TICKET'
  | 'REFUND'
  | 'OTHER'

export type BillingInterval = 'MONTHLY' | 'ANNUAL'

export interface StudioReader {
  id: number
  email: string
  displayName: string
  username?: string | null
}

export interface MembershipPlan {
  id: number
  name: string
  slug: string
  description: string
  price: string
  currency: string
  durationDays?: number
  billingInterval: BillingInterval
  benefits: string[]
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface MembershipPlanPayload {
  name: string
  slug: string
  description: string
  price: string
  currency: string
  durationDays?: number
  billingInterval: BillingInterval
  benefits: string[]
  isActive: boolean
}

export type MembershipPlanUpdatePayload = Partial<MembershipPlanPayload>

export interface CreatorMembership {
  id: number
  reader: StudioReader
  plan: MembershipPlan
  status: MembershipStatus
  startDate: string
  periodStart: string | null
  periodEnd: string | null
  cancelledAt: string | null
  isCurrentlyActive: boolean
  transactionReference: string | null
  createdAt: string
  updatedAt: string
}

export interface CreatorArticlePurchase {
  id: number
  reader: StudioReader
  articleId: number
  articleSlug: string
  articleTitle: string
  amount: string
  currency: string
  status: ArticlePurchaseStatus
  transactionReference: string
  purchasedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface PaymentMismatchReason {
  reason?: string
  expectedAmount?: string
  receivedAmount?: string | null
  expectedCurrency?: string
  receivedCurrency?: string | null
}

export interface CreatorPaymentTransaction {
  id: number
  reader: StudioReader
  amount: string
  currency: string
  transactionType: PaymentTransactionType
  status: PaymentTransactionStatus
  internalReference: string
  externalReference: string | null
  mismatchReason: PaymentMismatchReason | null
  verifyReasonCode?: string
  verifyMessage?: string
  lastVerifyAt?: string | null
  verifyAttempts?: number
  confirmedAt: string | null
  refundedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ReaderMembership {
  id: number
  plan: MembershipPlan
  status: MembershipStatus
  startDate: string
  periodStart: string | null
  periodEnd: string | null
  cancelledAt: string | null
  isCurrentlyActive: boolean
  isComplimentary: boolean
  grantedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ReaderArticlePurchase {
  id: number
  articleId: number
  articleSlug: string
  articleTitle: string
  amount: string
  currency: string
  status: ArticlePurchaseStatus
  transactionReference: string
  purchasedAt: string | null
  expiresAt: string | null
  isComplimentary: boolean
  grantedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ReaderPaymentTransaction {
  id: number
  amount: string
  currency: string
  transactionType: PaymentTransactionType
  status: PaymentTransactionStatus
  internalReference: string
  relatedMembershipId: number | null
  relatedMembershipPlan: MembershipPlan | null
  relatedPurchaseId: number | null
  relatedArticleId: number | null
  confirmedAt: string | null
  refundedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ReaderEntitlement {
  id: number
  kind: string
  status: string
  sourceMembership: number | null
  sourcePurchase: number | null
  startsAt: string | null
  endsAt: string | null
  isActiveAt: boolean
}

export interface MembershipPaymentInitialization {
  authorizationUrl: string
  reference: string
  accessCode: string | null
}

export interface MembershipPaymentVerification {
  status: 'successful' | 'pending'
  reference: string
  transactionType?: string
  order?: {
    id?: number
    orderNumber?: string
  }
  membership?: {
    id: number
    status: MembershipStatus
    periodStart: string | null
    periodEnd: string | null
  }
}

export interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface MembershipFilters {
  status?: MembershipStatus
  plan?: string
  page?: number
  pageSize?: number
}

export interface PurchaseFilters {
  status?: ArticlePurchaseStatus
  page?: number
  pageSize?: number
}

export interface TransactionFilters {
  status?: PaymentTransactionStatus
  transactionType?: PaymentTransactionType
  search?: string
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export type StudioReverifyOutcome =
  | 'successful'
  | 'pending'
  | 'failed'
  | 'mismatch'
  | 'ignored'
  | 'unavailable'

export interface StudioPaymentReverifyResult {
  outcome: StudioReverifyOutcome
  payment: CreatorPaymentTransaction
}

export interface StudioPaymentReconcileAllResult {
  checked: number
  completed: number
  stillPending: number
  failed: number
  unavailable: number
  summary: string
  unresolvedReasons: Array<{ reference: string; reasonCode: string }>
}
