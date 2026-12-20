import { getJson, patchJson, postJson } from '../auth/apiClient'
import type {
  StudioCommunityActivity,
  StudioCommunityComment,
  StudioCommentStatus,
  StudioDashboard,
  StudioNewsletterDraft,
  StudioNewsletterDraftPayload,
  StudioNewsletterCampaign,
  StudioNewsletterSubscriber,
  StudioNewsletterSubscriberStatus,
  StudioPage,
  StudioReader,
  StudioReaderEntitlement,
  StudioReaderFilters,
  StudioReaderMembership,
  StudioReaderPurchase,
  StudioReaderTransaction,
  StudioRevenueLine,
} from './studioTypes'

interface ReaderResponse {
  id: number
  email: string
  display_name: string
  created_at: string
  is_active: boolean
  owner_note?: string
  account_type?: 'Reader' | 'Member'
  pass_expires_at?: string | null
  articles_bought?: number
}

interface PageResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

interface ReaderMembershipResponse {
  id: number
  plan_name: string
  plan_slug: string
  billing_interval: string
  status: string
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

interface ReaderPurchaseResponse {
  id: number
  article_title: string
  article_slug: string
  amount: string
  currency: string
  status: string
  purchased_at: string | null
  expires_at?: string | null
  is_complimentary?: boolean
  granted_at?: string | null
  created_at: string
}

interface ReaderTransactionResponse {
  id: number
  amount: string
  currency: string
  transaction_type: string
  status: string
  internal_reference: string
  related_membership_plan: string | null
  confirmed_at: string | null
  refunded_at: string | null
  created_at: string
}

interface ReaderEntitlementResponse {
  id: number
  kind: string
  status: string
  source_membership: number | null
  source_purchase: number | null
  starts_at: string
  ends_at: string | null
  created_at: string
  is_active_at: boolean
}

interface DashboardResponse {
  generated_at: string
  financial_period: {
    start: string
    end: string
    timezone: string
    label: string
  }
  summary: {
    registered_readers: number
    active_memberships: number
    published_articles: number
    draft_articles: number
    promotions: number
    eligible_promotions: number
  }
  revenue: {
    memberships: Array<{
      currency: string
      amount: string
      successful_transactions: number
    }>
    article_purchases: Array<{
      currency: string
      amount: string
      successful_transactions: number
    }>
  }
  today_revenue?: {
    memberships: Array<{ currency: string; amount: string; successful_transactions: number }>
    article_purchases: Array<{ currency: string; amount: string; successful_transactions: number }>
  }
  summary_extra?: {
    scheduled_articles: number
    pending_payments: number
    open_community_reports: number
    upcoming_events: number
    new_readers_this_month: number
    revenue_today?: string
    orders_to_prepare?: number
  }
  needs_attention?: Array<{
    kind: string
    label: string
    amount: string
    created_at: string
  }>
  recent_readers: ReaderResponse[]
  recent_transactions: Array<{
    id: number
    reader: {
      id: number
      email: string
      display_name: string
    }
    amount: string
    currency: string
    transaction_type: string
    status: string
    internal_reference: string
    created_at: string
    confirmed_at: string | null
    refunded_at: string | null
  }>
  recent_community_activity?: Array<{
    id: number
    article_title: string
    article_slug: string
    author_name: string
    content: string
    status: string
    created_at: string
  }>
}

interface CommunityCommentResponse {
  id: number
  article_title: string
  article_slug: string
  author_name: string
  content: string
  status: StudioCommentStatus
  moderated_at: string | null
  moderation_note: string
  created_at: string
}

interface NewsletterDraftResponse {
  id: number
  title: string
  subject: string
  preheader: string
  body_text: string
  status: 'DRAFT' | 'ARCHIVED'
  created_at: string
  updated_at: string
}

interface NewsletterSubscriberResponse {
  id: number
  email: string
  status: Exclude<StudioNewsletterSubscriberStatus, ''>
  requested_at: string
  confirmed_at: string | null
  unsubscribed_at: string | null
  created_at: string
}

interface NewsletterCampaignResponse {
  id: number
  draft: number
  draft_title: string
  status: StudioNewsletterCampaign['status']
  recipient_count: number
  accepted_count: number
  failed_count: number
  created_at: string
  completed_at: string | null
}

function mapReader(reader: ReaderResponse): StudioReader {
  return {
    id: reader.id,
    email: reader.email,
    displayName: reader.display_name,
    createdAt: reader.created_at,
    isActive: reader.is_active,
    ownerNote: reader.owner_note ?? '',
    accountType: reader.account_type ?? 'Reader',
    passExpiresAt: reader.pass_expires_at ?? null,
    articlesBought: reader.articles_bought ?? 0,
  }
}

function mapPage<Response, Item>(
  response: PageResponse<Response>,
  mapper: (item: Response) => Item,
): StudioPage<Item> {
  return {
    count: response.count,
    next: response.next,
    previous: response.previous,
    results: response.results.map(mapper),
  }
}

function buildQuery(filters: Record<string, string | number | undefined>) {
  const searchParams = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value))
    }
  })
  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

function mapRevenue(lines: DashboardResponse['revenue']['memberships']): StudioRevenueLine[] {
  return lines.map((line) => ({
    currency: line.currency,
    amount: line.amount,
    successfulTransactions: line.successful_transactions,
  }))
}

function mapCommunityActivity(
  item: NonNullable<DashboardResponse['recent_community_activity']>[number],
): StudioCommunityActivity {
  return {
    id: item.id,
    articleTitle: item.article_title,
    articleSlug: item.article_slug,
    readerName: item.author_name,
    content: item.content,
    status: item.status,
    createdAt: item.created_at,
  }
}

function mapCommunityComment(item: CommunityCommentResponse): StudioCommunityComment {
  return {
    id: item.id,
    articleTitle: item.article_title,
    articleSlug: item.article_slug,
    authorName: item.author_name,
    content: item.content,
    status: item.status,
    moderatedAt: item.moderated_at,
    moderationNote: item.moderation_note,
    createdAt: item.created_at,
  }
}

function mapNewsletterDraft(item: NewsletterDraftResponse): StudioNewsletterDraft {
  return {
    id: item.id,
    title: item.title,
    subject: item.subject,
    preheader: item.preheader,
    bodyText: item.body_text,
    status: item.status,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  }
}

function mapNewsletterSubscriber(
  item: NewsletterSubscriberResponse,
): StudioNewsletterSubscriber {
  return {
    id: item.id,
    email: item.email,
    status: item.status,
    requestedAt: item.requested_at,
    confirmedAt: item.confirmed_at,
    unsubscribedAt: item.unsubscribed_at,
    createdAt: item.created_at,
  }
}

function mapNewsletterCampaign(
  item: NewsletterCampaignResponse,
): StudioNewsletterCampaign {
  return {
    id: item.id,
    draft: item.draft,
    draftTitle: item.draft_title,
    status: item.status,
    recipientCount: item.recipient_count,
    acceptedCount: item.accepted_count,
    failedCount: item.failed_count,
    createdAt: item.created_at,
    completedAt: item.completed_at,
  }
}

export const studioApi = {
  async getDashboard(): Promise<StudioDashboard> {
    const response = await getJson<DashboardResponse>('/studio/dashboard/')
    return {
      generatedAt: response.generated_at,
      financialPeriod: response.financial_period,
      summary: {
        registeredReaders: response.summary.registered_readers,
        activeMemberships: response.summary.active_memberships,
        publishedArticles: response.summary.published_articles,
        draftArticles: response.summary.draft_articles,
        promotions: response.summary.promotions,
        eligiblePromotions: response.summary.eligible_promotions,
      },
      revenue: {
        memberships: mapRevenue(response.revenue.memberships),
        articlePurchases: mapRevenue(response.revenue.article_purchases),
      },
      ...(response.today_revenue && {
        todayRevenue: {
          memberships: mapRevenue(response.today_revenue.memberships),
          articlePurchases: mapRevenue(response.today_revenue.article_purchases),
        },
      }),
      ...(response.summary_extra && {
        summaryExtra: {
          scheduledArticles: response.summary_extra.scheduled_articles,
          pendingPayments: response.summary_extra.pending_payments,
          openCommunityReports: response.summary_extra.open_community_reports,
          upcomingEvents: response.summary_extra.upcoming_events,
          newReadersThisMonth: response.summary_extra.new_readers_this_month,
          revenueToday: response.summary_extra.revenue_today,
          ordersToPrepare: response.summary_extra.orders_to_prepare,
          needsAttention: response.needs_attention?.map((row) => ({
            kind: row.kind,
            label: row.label,
            amount: row.amount,
            createdAt: row.created_at,
          })),
        },
      }),
      recentReaders: response.recent_readers.map(mapReader),
      recentTransactions: response.recent_transactions.map((item) => ({
        id: item.id,
        reader: {
          id: item.reader.id,
          email: item.reader.email,
          displayName: item.reader.display_name,
        },
        amount: item.amount,
        currency: item.currency,
        transactionType: item.transaction_type,
        status: item.status,
        internalReference: item.internal_reference,
        createdAt: item.created_at,
        confirmedAt: item.confirmed_at,
        refundedAt: item.refunded_at,
      })),
      recentCommunityActivity:
        response.recent_community_activity?.map(mapCommunityActivity) ?? [],
    }
  },

  async getReaders(
    filters: StudioReaderFilters = {},
  ): Promise<StudioPage<StudioReader>> {
    const response = await getJson<PageResponse<ReaderResponse>>(
      `/studio/readers/${buildQuery({
        search: filters.search,
        status: filters.status,
        type: filters.type,
        page: filters.page,
        page_size: filters.pageSize,
      })}`,
    )
    return mapPage(response, mapReader)
  },

  async getReader(id: number): Promise<StudioReader> {
    const reader = await getJson<ReaderResponse>(`/studio/readers/${id}/`)
    return mapReader(reader)
  },

  async getReaderMemberships(
    id: number,
    page = 1,
  ): Promise<StudioPage<StudioReaderMembership>> {
    const response = await getJson<PageResponse<ReaderMembershipResponse>>(
      `/studio/readers/${id}/memberships/${buildQuery({ page })}`,
    )
    return mapPage(response, (membership) => ({
      id: membership.id,
      planName: membership.plan_name,
      planSlug: membership.plan_slug,
      billingInterval: membership.billing_interval,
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
    }))
  },

  async getReaderPurchases(
    id: number,
    page = 1,
  ): Promise<StudioPage<StudioReaderPurchase>> {
    const response = await getJson<PageResponse<ReaderPurchaseResponse>>(
      `/studio/readers/${id}/purchases/${buildQuery({ page })}`,
    )
    return mapPage(response, (purchase) => ({
      id: purchase.id,
      articleTitle: purchase.article_title,
      articleSlug: purchase.article_slug,
      amount: purchase.amount,
      currency: purchase.currency,
      status: purchase.status,
      purchasedAt: purchase.purchased_at,
      expiresAt: purchase.expires_at ?? null,
      isComplimentary: Boolean(purchase.is_complimentary),
      grantedAt: purchase.granted_at ?? null,
      createdAt: purchase.created_at,
    }))
  },

  async getReaderTransactions(
    id: number,
    page = 1,
  ): Promise<StudioPage<StudioReaderTransaction>> {
    const response = await getJson<PageResponse<ReaderTransactionResponse>>(
      `/studio/readers/${id}/transactions/${buildQuery({ page })}`,
    )
    return mapPage(response, (transaction) => ({
      id: transaction.id,
      amount: transaction.amount,
      currency: transaction.currency,
      transactionType: transaction.transaction_type,
      status: transaction.status,
      internalReference: transaction.internal_reference,
      relatedMembershipPlan: transaction.related_membership_plan,
      confirmedAt: transaction.confirmed_at,
      refundedAt: transaction.refunded_at,
      createdAt: transaction.created_at,
    }))
  },

  async getReaderEntitlements(
    id: number,
    page = 1,
  ): Promise<StudioPage<StudioReaderEntitlement>> {
    const response = await getJson<PageResponse<ReaderEntitlementResponse>>(
      `/studio/readers/${id}/entitlements/${buildQuery({ page })}`,
    )
    return mapPage(response, (entitlement) => ({
      id: entitlement.id,
      kind: entitlement.kind,
      status: entitlement.status,
      sourceMembership: entitlement.source_membership,
      sourcePurchase: entitlement.source_purchase,
      startsAt: entitlement.starts_at,
      endsAt: entitlement.ends_at,
      createdAt: entitlement.created_at,
      isActiveAt: entitlement.is_active_at,
    }))
  },

  async updateReaderNote(id: number, ownerNote: string): Promise<StudioReader> {
    const response = await patchJson<ReaderResponse>(`/studio/readers/${id}/`, {
      owner_note: ownerNote,
    })
    return mapReader(response)
  },

  async grantComplimentaryMembership(
    id: number,
    payload: { plan_id?: number; duration_days?: number },
  ): Promise<StudioReaderMembership> {
    const response = await postJson<ReaderMembershipResponse>(
      `/studio/readers/${id}/complimentary/membership/`,
      payload,
    )
    return {
      id: response.id,
      planName: response.plan_name,
      planSlug: response.plan_slug,
      billingInterval: response.billing_interval,
      status: response.status,
      startDate: response.start_date,
      periodStart: response.period_start,
      periodEnd: response.period_end,
      cancelledAt: response.cancelled_at,
      isCurrentlyActive: response.is_currently_active,
      isComplimentary: Boolean(response.is_complimentary),
      grantedAt: response.granted_at ?? null,
      createdAt: response.created_at,
      updatedAt: response.updated_at,
    }
  },

  async grantComplimentaryArticle(
    id: number,
    payload: { article_id: number; duration_days?: number },
  ): Promise<StudioReaderPurchase> {
    const response = await postJson<ReaderPurchaseResponse>(
      `/studio/readers/${id}/complimentary/article/`,
      payload,
    )
    return {
      id: response.id,
      articleTitle: response.article_title,
      articleSlug: response.article_slug,
      amount: response.amount,
      currency: response.currency,
      status: response.status,
      purchasedAt: response.purchased_at,
      expiresAt: response.expires_at ?? null,
      isComplimentary: Boolean(response.is_complimentary),
      grantedAt: response.granted_at ?? null,
      createdAt: response.created_at,
    }
  },

  async revokeComplimentary(
    id: number,
    payload: { membership_id?: number; purchase_id?: number },
  ): Promise<void> {
    await postJson(`/studio/readers/${id}/complimentary/revoke/`, payload)
  },

  async getCommunityComments(
    filters: { status?: StudioCommentStatus | ''; search?: string; page?: number } = {},
  ): Promise<StudioPage<StudioCommunityComment>> {
    const response = await getJson<PageResponse<CommunityCommentResponse>>(
      `/studio/community/comments/${buildQuery(filters)}`,
    )
    return mapPage(response, mapCommunityComment)
  },

  async moderateCommunityComment(
    id: number,
    status: StudioCommentStatus,
    moderationNote = '',
  ): Promise<StudioCommunityComment> {
    const response = await postJson<CommunityCommentResponse>(
      `/studio/community/comments/${id}/moderate/`,
      { status, moderation_note: moderationNote },
    )
    return mapCommunityComment(response)
  },

  async getNewsletterDrafts(
    status: 'DRAFT' | 'ARCHIVED' | '' = '',
  ): Promise<StudioPage<StudioNewsletterDraft>> {
    const response = await getJson<PageResponse<NewsletterDraftResponse>>(
      `/studio/newsletter/drafts/${buildQuery({ status })}`,
    )
    return mapPage(response, mapNewsletterDraft)
  },

  async createNewsletterDraft(
    payload: StudioNewsletterDraftPayload,
  ): Promise<StudioNewsletterDraft> {
    const response = await postJson<NewsletterDraftResponse>(
      '/studio/newsletter/drafts/',
      {
        title: payload.title,
        subject: payload.subject,
        preheader: payload.preheader,
        body_text: payload.bodyText,
        status: payload.status ?? 'DRAFT',
      },
    )
    return mapNewsletterDraft(response)
  },

  async updateNewsletterDraft(
    id: number,
    payload: Partial<StudioNewsletterDraftPayload>,
  ): Promise<StudioNewsletterDraft> {
    const response = await patchJson<NewsletterDraftResponse>(
      `/studio/newsletter/drafts/${id}/`,
      {
        ...(payload.title === undefined ? {} : { title: payload.title }),
        ...(payload.subject === undefined ? {} : { subject: payload.subject }),
        ...(payload.preheader === undefined ? {} : { preheader: payload.preheader }),
        ...(payload.bodyText === undefined ? {} : { body_text: payload.bodyText }),
        ...(payload.status === undefined ? {} : { status: payload.status }),
      },
    )
    return mapNewsletterDraft(response)
  },

  async getNewsletterSubscribers(
    status: StudioNewsletterSubscriberStatus = '',
    page = 1,
  ): Promise<StudioPage<StudioNewsletterSubscriber>> {
    const response = await getJson<PageResponse<NewsletterSubscriberResponse>>(
      `/studio/newsletter/subscribers/${buildQuery({ status, page })}`,
    )
    return mapPage(response, mapNewsletterSubscriber)
  },

  async addNewsletterSubscriber(email: string): Promise<StudioNewsletterSubscriber> {
    const response = await postJson<NewsletterSubscriberResponse>(
      '/studio/newsletter/subscribers/add/',
      { email },
    )
    return mapNewsletterSubscriber(response)
  },

  async removeNewsletterSubscriber(id: number): Promise<StudioNewsletterSubscriber> {
    const response = await postJson<NewsletterSubscriberResponse>(
      `/studio/newsletter/subscribers/${id}/remove/`,
      {},
    )
    return mapNewsletterSubscriber(response)
  },

  async getNewsletterCampaigns(): Promise<StudioPage<StudioNewsletterCampaign>> {
    const response = await getJson<PageResponse<NewsletterCampaignResponse>>(
      '/studio/newsletter/campaigns/',
    )
    return mapPage(response, mapNewsletterCampaign)
  },

  async sendNewsletterDraft(draftId: number): Promise<StudioNewsletterCampaign> {
    const response = await postJson<NewsletterCampaignResponse>(
      `/studio/newsletter/drafts/${draftId}/send/`,
      {},
    )
    return mapNewsletterCampaign(response)
  },
}
