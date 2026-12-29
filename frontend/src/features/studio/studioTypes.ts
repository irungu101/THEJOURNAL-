export type StudioReaderStatus = 'active' | 'inactive' | 'banned' | ''

export interface StudioReader {
  id: number
  email: string
  username?: string
  displayName: string
  createdAt: string
  isActive: boolean
  isBanned?: boolean
  bannedAt?: string | null
  bannedReason?: string
  ownerNote: string
  accountType: 'Reader' | 'Member'
  passExpiresAt: string | null
  articlesBought: number
}

export type StudioAccountFilter = 'all' | 'members' | 'not_members' | 'suspended' | 'staff'
export type StudioAccountSort = 'newest' | 'name' | 'pass_expiry'

export interface StudioAccount {
  id: number
  username: string
  displayName: string
  email: string
  role: string
  isStaffAccount: boolean
  isSelf: boolean
  isActive: boolean
  isBanned: boolean
  bannedAt: string | null
  bannedReason: string
  accountType: 'Reader' | 'Member'
  passExpiresAt: string | null
  articlesBought: number
  createdAt: string
  lastLogin: string | null
}

export interface StudioAccountAuditEntry {
  id: number
  action: string
  actionLabel: string
  actorEmail: string
  actorUsername: string
  targetEmail: string
  targetUsername: string
  targetId: number | null
  reason: string
  createdAt: string
}

export interface StudioAccountDetail {
  profile: StudioAccount & { ownerNote: string; isOwnerAccount: boolean }
  pass: {
    id: number
    planName: string
    status: string
    isActive: boolean
    startedAt: string | null
    expiresAt: string | null
    isComplimentary: boolean
    pricePaid: string | null
  } | null
  stats: {
    articlesBought: number
    totalSpent: string
    currency: string
    orders: number
    tickets: number
  }
  recentAudit: StudioAccountAuditEntry[]
}

export interface StudioReaderFilters {
  search?: string
  status?: StudioReaderStatus
  type?: '' | 'reader' | 'member'
  page?: number
  pageSize?: number
}

export interface StudioPage<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface StudioReaderMembership {
  id: number
  planName: string
  planSlug: string
  billingInterval: string
  status: string
  startDate: string
  periodStart: string | null
  periodEnd: string | null
  cancelledAt: string | null
  revokedAt?: string | null
  revokeReason?: string
  isCurrentlyActive: boolean
  isComplimentary: boolean
  grantedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface StudioReaderPurchase {
  id: number
  articleTitle: string
  articleSlug: string
  amount: string
  currency: string
  status: string
  purchasedAt: string | null
  expiresAt: string | null
  isComplimentary: boolean
  grantedAt: string | null
  createdAt: string
}

export interface StudioReaderTransaction {
  id: number
  amount: string
  currency: string
  transactionType: string
  status: string
  internalReference: string
  relatedMembershipPlan: string | null
  confirmedAt: string | null
  refundedAt: string | null
  createdAt: string
}

export interface StudioReaderEntitlement {
  id: number
  kind: string
  status: string
  sourceMembership: number | null
  sourcePurchase: number | null
  startsAt: string
  endsAt: string | null
  createdAt: string
  isActiveAt: boolean
}

export interface StudioRevenueLine {
  currency: string
  amount: string
  successfulTransactions: number
}

export interface StudioDashboard {
  generatedAt: string
  financialPeriod: {
    start: string
    end: string
    timezone: string
    label: string
  }
  summary: {
    registeredReaders: number
    activeMemberships: number
    publishedArticles: number
    draftArticles: number
    promotions: number
    eligiblePromotions: number
  }
  revenue: {
    memberships: StudioRevenueLine[]
    articlePurchases: StudioRevenueLine[]
  }
  todayRevenue?: {
    memberships: StudioRevenueLine[]
    articlePurchases: StudioRevenueLine[]
  }
  summaryExtra?: {
    scheduledArticles: number
    pendingPayments: number
    openCommunityReports: number
    upcomingEvents: number
    newReadersThisMonth: number
    revenueToday?: string
    ordersToPrepare?: number
    unreadMessages?: number
    lowStockCount?: number
    eventsThisWeek?: Array<{
      id: number
      title: string
      slug: string
      startAt: string
      ticketsSold: number
    }>
    hasMembershipPlans?: boolean
    hasProducts?: boolean
    hasEvents?: boolean
    needsAttention?: Array<{ kind: string; label: string; amount: string; createdAt: string }>
  }
  recentReaders: StudioReader[]
  recentTransactions: Array<{
    id: number
    reader: Pick<StudioReader, 'id' | 'email' | 'displayName'>
    amount: string
    currency: string
    transactionType: string
    status: string
    internalReference: string
    createdAt: string
    confirmedAt: string | null
    refundedAt: string | null
  }>
  recentCommunityActivity: StudioCommunityActivity[]
}

export interface StudioCommunityActivity {
  id: number
  articleTitle: string
  articleSlug: string
  readerName: string
  content: string
  status: string
  createdAt: string
}

export type StudioCommentStatus = 'PUBLISHED' | 'HIDDEN'

export interface StudioCommunityComment {
  id: number
  articleTitle: string
  articleSlug: string
  authorName: string
  content: string
  status: StudioCommentStatus
  moderatedAt: string | null
  moderationNote: string
  createdAt: string
}
