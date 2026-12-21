import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Pencil,
  RefreshCw,
  X,
} from 'lucide-react'
import { ApiError } from '../features/auth/apiClient'
import {
  useCreateMembershipPlan,
  useCreatorMemberships,
  useCreatorPlans,
  useCreatorPurchases,
  useUpdateMembershipPlan,
} from '../features/memberships/membershipQueries'
import type {
  ArticlePurchaseStatus,
  BillingInterval,
  MembershipPlan,
  MembershipPlanPayload,
  MembershipStatus,
} from '../features/memberships/membershipTypes'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipReaderLabel,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import './StudioMemberships.css'

const pageSize = 20

type MembershipView = 'memberships' | 'plans' | 'purchases'

interface PlanFormValues {
  name: string
  slug: string
  description: string
  price: string
  currency: string
  billingInterval: BillingInterval
  durationDays: string
  benefits: string
  isActive: boolean
}

const emptyPlan: PlanFormValues = {
  name: '',
  slug: '',
  description: '',
  price: '',
  currency: 'USD',
  billingInterval: 'MONTHLY',
  durationDays: '30',
  benefits: '',
  isActive: true,
}

const membershipStatuses: Array<{ value: MembershipStatus | ''; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'FAILED', label: 'Failed' },
]

const purchaseStatuses: Array<{ value: ArticlePurchaseStatus | ''; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'SUCCESSFUL', label: 'Successful' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'REFUNDED', label: 'Reversed' },
]

const tabs: Array<{ key: MembershipView; label: string }> = [
  { key: 'memberships', label: 'Memberships' },
  { key: 'plans', label: 'Plans' },
  { key: 'purchases', label: 'Article purchases' },
]

function errorText(error: unknown) {
  if (error instanceof ApiError) {
    const fieldMessages = Object.entries(error.fieldErrors)
      .map(([field, message]) => `${field.replaceAll('_', ' ')}: ${message}`)
    return fieldMessages.length
      ? `${error.message} ${fieldMessages.join(' ')}`
      : error.message
  }
  return error instanceof Error ? error.message : 'The request could not be completed.'
}

function StudioMembershipsPage() {
  const [view, setView] = useState<MembershipView>('memberships')
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus | ''>('')
  const [membershipPlan, setMembershipPlan] = useState('')
  const [purchaseStatus, setPurchaseStatus] = useState<ArticlePurchaseStatus | ''>('')
  const [page, setPage] = useState(1)
  const [isPlanFormOpen, setIsPlanFormOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<MembershipPlan | null>(null)
  const [planValues, setPlanValues] = useState<PlanFormValues>(emptyPlan)
  const [planError, setPlanError] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  const plansQuery = useCreatorPlans(view === 'plans' || view === 'memberships')
  const membershipsQuery = useCreatorMemberships({
    status: membershipStatus || undefined,
    plan: membershipPlan || undefined,
    page,
    pageSize,
  }, view === 'memberships')
  const purchasesQuery = useCreatorPurchases({
    status: purchaseStatus || undefined,
    page,
    pageSize,
  }, view === 'purchases')
  const createPlan = useCreateMembershipPlan()
  const updatePlan = useUpdateMembershipPlan()

  const plans = plansQuery.data ?? []
  const planSaving = createPlan.isPending || updatePlan.isPending
  const membershipPage = membershipsQuery.data
  const purchasePage = purchasesQuery.data
  const visiblePage = view === 'memberships' ? membershipPage : purchasePage
  const totalPages = Math.max(1, Math.ceil((visiblePage?.count ?? 0) / pageSize))

  function changeView(nextView: MembershipView) {
    setView(nextView)
    setPage(1)
    setActionError('')
    setNotice('')
  }

  function openCreatePlan() {
    setEditingPlan(null)
    setPlanValues(emptyPlan)
    setPlanError('')
    setNotice('')
    setIsPlanFormOpen(true)
  }

  function openEditPlan(plan: MembershipPlan) {
    setEditingPlan(plan)
    setPlanValues({
      name: plan.name,
      slug: plan.slug,
      description: plan.description,
      price: plan.price,
      currency: plan.currency,
      billingInterval: plan.billingInterval,
      durationDays: String(plan.durationDays ?? 30),
      benefits: plan.benefits.join('\n'),
      isActive: plan.isActive,
    })
    setPlanError('')
    setNotice('')
    setIsPlanFormOpen(true)
  }

  function closePlanForm() {
    if (planSaving) return
    setIsPlanFormOpen(false)
    setEditingPlan(null)
    setPlanValues(emptyPlan)
    setPlanError('')
  }

  async function submitPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPlanError('')
    setNotice('')

    const parsedPrice = Number(planValues.price)
    if (!planValues.name.trim() || !planValues.slug.trim()) {
      setPlanError('Enter both a plan name and URL slug.')
      return
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setPlanError('Enter a valid non-negative price.')
      return
    }
    if (!/^[A-Za-z]{3}$/.test(planValues.currency.trim())) {
      setPlanError('Enter a three-letter currency code, such as KES.')
      return
    }
    const parsedDays = Number(planValues.durationDays)
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
      setPlanError('Enter the duration in whole days between 1 and 3650.')
      return
    }

    const payload: MembershipPlanPayload = {
      name: planValues.name.trim(),
      slug: planValues.slug.trim(),
      description: planValues.description.trim(),
      price: parsedPrice.toFixed(2),
      currency: planValues.currency.trim().toUpperCase(),
      billingInterval: planValues.billingInterval,
      durationDays: parsedDays,
      benefits: planValues.benefits
        .split('\n')
        .map((benefit) => benefit.trim())
        .filter(Boolean),
      isActive: planValues.isActive,
    }

    try {
      if (editingPlan) {
        await updatePlan.mutateAsync({ id: editingPlan.id, payload })
        setNotice('Membership plan updated.')
      } else {
        await createPlan.mutateAsync(payload)
        setNotice('Membership plan created.')
      }
      setIsPlanFormOpen(false)
      setEditingPlan(null)
      setPlanValues(emptyPlan)
    } catch (error) {
      setPlanError(errorText(error))
    }
  }

  async function togglePlan(plan: MembershipPlan) {
    const nextActive = !plan.isActive
    if (
      !nextActive
      && !window.confirm(
        `Deactivate “${plan.name}”? Existing membership and transaction records will remain unchanged.`,
      )
    ) {
      return
    }
    setActionError('')
    setNotice('')
    try {
      await updatePlan.mutateAsync({
        id: plan.id,
        payload: { isActive: nextActive },
      })
      setNotice(`Plan ${nextActive ? 'activated' : 'deactivated'}.`)
    } catch (error) {
      setActionError(errorText(error))
    }
  }

  function changeMembershipStatus(value: string) {
    setMembershipStatus(value as MembershipStatus | '')
    setPage(1)
  }

  function changePurchaseStatus(value: string) {
    setPurchaseStatus(value as ArticlePurchaseStatus | '')
    setPage(1)
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-memberships-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Reader support</span>
        <h1 id="studio-page-title">Memberships</h1>
        <p>Review membership records and configure the plans offered by your publication.</p>
      </header>

      <nav aria-label="Membership management views" className="studio-membership-tabs">
        {tabs.map((tab) => (
          <button
            aria-current={view === tab.key ? 'page' : undefined}
            className={view === tab.key ? 'is-selected' : ''}
            key={tab.key}
            onClick={() => changeView(tab.key)}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {notice && <p className="studio-membership-notice" role="status">{notice}</p>}
      {actionError && <p className="studio-membership-error" role="alert">{actionError}</p>}

      {view === 'plans' && (
        <section aria-labelledby="studio-plans-title" className="studio-membership-panel">
          <header className="studio-membership-panel-heading">
            <div>
              <h2 id="studio-plans-title">Membership plans</h2>
              <p>Billing intervals describe plan configuration; recurring billing and automatic renewals are not provided here.</p>
            </div>
            {!isPlanFormOpen && (
              <button className="studio-membership-primary" onClick={openCreatePlan} type="button">
                <CirclePlus aria-hidden="true" size={16} /> Create plan
              </button>
            )}
          </header>

          {planError && <p className="studio-membership-error" role="alert">{planError}</p>}
          {isPlanFormOpen && (
            <form className="studio-plan-form" noValidate onSubmit={(event) => void submitPlan(event)}>
              <div className="studio-plan-form-heading">
                <h3>{editingPlan ? 'Edit plan' : 'Create a plan'}</h3>
                <button
                  aria-label="Close plan form"
                  className="studio-membership-icon-button"
                  disabled={planSaving}
                  onClick={closePlanForm}
                  type="button"
                >
                  <X aria-hidden="true" size={17} />
                </button>
              </div>
              <div className="studio-plan-form-grid">
                <label className="studio-membership-field">
                  <span>Plan name *</span>
                  <input
                    autoComplete="off"
                    maxLength={150}
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, name: event.target.value }))
                    }
                    required
                    value={planValues.name}
                  />
                </label>
                <label className="studio-membership-field">
                  <span>URL slug *</span>
                  <input
                    autoComplete="off"
                    maxLength={150}
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, slug: event.target.value }))
                    }
                    required
                    value={planValues.slug}
                  />
                  <small>Must be unique. Changing it affects the public plan URL.</small>
                </label>
                <label className="studio-membership-field">
                  <span>Price *</span>
                  <input
                    inputMode="decimal"
                    min="0"
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, price: event.target.value }))
                    }
                    required
                    step="0.01"
                    type="number"
                    value={planValues.price}
                  />
                </label>
                <label className="studio-membership-field">
                  <span>Currency *</span>
                  <input
                    maxLength={3}
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, currency: event.target.value }))
                    }
                    required
                    value={planValues.currency}
                  />
                </label>
                <label className="studio-membership-field">
                  <span>Duration (days) *</span>
                  <input
                    inputMode="numeric"
                    min={1}
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, durationDays: event.target.value }))
                    }
                    required
                    type="number"
                    value={planValues.durationDays}
                  />
                  <small>How long one pass lasts. Renewals add this time to the current expiry.</small>
                </label>
                <label className="studio-membership-field">
                  <span>Billing label *</span>
                  <select
                    onChange={(event) =>
                      setPlanValues((current) => ({
                        ...current,
                        billingInterval: event.target.value as BillingInterval,
                      }))
                    }
                    value={planValues.billingInterval}
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="ANNUAL">Annual</option>
                  </select>
                </label>
                <label className="studio-membership-field studio-plan-description">
                  <span>Description</span>
                  <textarea
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, description: event.target.value }))
                    }
                    rows={3}
                    value={planValues.description}
                  />
                </label>
                <label className="studio-membership-field studio-plan-benefits">
                  <span>Benefits</span>
                  <textarea
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, benefits: event.target.value }))
                    }
                    placeholder="One benefit per line"
                    rows={4}
                    value={planValues.benefits}
                  />
                </label>
                <label className="studio-membership-checkbox">
                  <input
                    checked={planValues.isActive}
                    onChange={(event) =>
                      setPlanValues((current) => ({ ...current, isActive: event.target.checked }))
                    }
                    type="checkbox"
                  />
                  Active and visible in public plan listings
                </label>
              </div>
              <div className="studio-membership-form-actions">
                <button
                  className="studio-membership-secondary"
                  disabled={planSaving}
                  onClick={closePlanForm}
                  type="button"
                >
                  Cancel
                </button>
                <button className="studio-membership-primary" disabled={planSaving} type="submit">
                  {planSaving ? 'Saving…' : editingPlan ? 'Save changes' : 'Create plan'}
                </button>
              </div>
            </form>
          )}

          {plansQuery.isLoading ? (
            <div className="studio-membership-loading" role="status">Loading plans…</div>
          ) : plansQuery.isError ? (
            <div className="studio-membership-empty" role="alert">
              <h3>Plans are unavailable.</h3>
              <p>{errorText(plansQuery.error)}</p>
              <button
                className="studio-membership-secondary"
                disabled={plansQuery.isFetching}
                onClick={() => void plansQuery.refetch()}
                type="button"
              >
                <RefreshCw aria-hidden="true" size={15} /> Try again
              </button>
            </div>
          ) : plans.length === 0 ? (
            <div className="studio-membership-empty">
              <h3>No plans yet.</h3>
              <p>Create a plan to define the membership options shown to readers.</p>
            </div>
          ) : (
            <div className="studio-plan-list">
              {plans.map((plan) => (
                <article className="studio-plan-card" key={plan.id}>
                  <div className="studio-plan-card-heading">
                    <div>
                      <span className={`studio-membership-status is-${plan.isActive ? 'active' : 'inactive'}`}>
                        {plan.isActive ? 'Active' : 'Inactive'}
                      </span>
                      <h3>{plan.name}</h3>
                      <p className="studio-plan-slug">/{plan.slug}</p>
                    </div>
                                          <p className="studio-plan-price">
                        <strong>{formatMembershipAmount(plan.price, plan.currency)}</strong>
                        <span>{plan.durationDays} days</span>
                      </p>
                  </div>
                  {plan.description && <p className="studio-plan-description-copy">{plan.description}</p>}
                  {plan.benefits.length > 0 && (
                    <ul className="studio-plan-benefits">
                      {plan.benefits.map((benefit, index) => (
                        <li key={`${benefit}-${index}`}>{benefit}</li>
                      ))}
                    </ul>
                  )}
                  <div className="studio-plan-card-actions">
                    <button
                      className="studio-membership-secondary"
                      onClick={() => openEditPlan(plan)}
                      type="button"
                    >
                      <Pencil aria-hidden="true" size={14} /> Edit
                    </button>
                    <button
                      className="studio-membership-secondary"
                      disabled={updatePlan.isPending}
                      onClick={() => void togglePlan(plan)}
                      type="button"
                    >
                      <Check aria-hidden="true" size={14} />
                      {plan.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {view === 'memberships' && (
        <section aria-labelledby="studio-members-records-title" className="studio-membership-panel">
          <header className="studio-membership-panel-heading">
            <div>
              <h2 id="studio-members-records-title">Membership records</h2>
              <p>Read-only records. Activation and cancellation are controlled by existing payment operations.</p>
            </div>
          </header>
          <div className="studio-membership-filters">
            <label>
              <span>Status</span>
              <select
                onChange={(event) => changeMembershipStatus(event.target.value)}
                value={membershipStatus}
              >
                {membershipStatuses.map((status) => (
                  <option key={status.value} value={status.value}>{status.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Plan</span>
              <select
                onChange={(event) => {
                  setMembershipPlan(event.target.value)
                  setPage(1)
                }}
                value={membershipPlan}
              >
                <option value="">All plans</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.slug}>{plan.name}</option>
                ))}
              </select>
            </label>
          </div>
          {plansQuery.isError && (
            <p className="studio-membership-inline-error" role="alert">
              Plan filters are unavailable until plans can be loaded.
            </p>
          )}
          {membershipsQuery.isLoading ? (
            <div className="studio-membership-loading" role="status">Loading membership records…</div>
          ) : membershipsQuery.isError ? (
            <div className="studio-membership-empty" role="alert">
              <h3>Membership records are unavailable.</h3>
              <p>{errorText(membershipsQuery.error)}</p>
              <button
                className="studio-membership-secondary"
                disabled={membershipsQuery.isFetching}
                onClick={() => void membershipsQuery.refetch()}
                type="button"
              >
                <RefreshCw aria-hidden="true" size={15} /> Try again
              </button>
            </div>
          ) : membershipPage?.results.length ? (
            <>
              <div className="studio-data-table-wrap">
                <table className="studio-data-table">
                  <caption className="sr-only">Membership records</caption>
                  <thead>
                    <tr>
                      <th scope="col">Reader</th>
                      <th scope="col">Plan</th>
                      <th scope="col">Status</th>
                      <th scope="col">Started</th>
                      <th scope="col">Expires</th>
                      <th scope="col">Transaction reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {membershipPage.results.map((membership) => (
                      <tr key={membership.id}>
                        <td>
                          <strong>{membershipReaderLabel(membership.reader.displayName, membership.reader.email)}</strong>
                          <small>{membership.reader.email}</small>
                        </td>
                        <td>{membership.plan.name}</td>
                        <td>
                          <span className={`studio-membership-status is-${membership.status.toLowerCase()}`}>
                            {membershipStatusLabel(membership.status)}
                          </span>
                          {membership.isCurrentlyActive && <small>Current</small>}
                        </td>
                        <td>{formatMembershipDate(membership.periodStart || membership.startDate)}</td>
                        <td>{formatMembershipDate(membership.periodEnd)}</td>
                        <td><code>{membership.transactionReference || '—'}</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                count={membershipPage.count}
                page={page}
                totalPages={totalPages}
                onPageChange={setPage}
                disabled={membershipsQuery.isFetching}
              />
            </>
          ) : (
            <div className="studio-membership-empty">
              <h3>No membership records match these filters.</h3>
              <p>Membership records appear after the existing payment workflow creates them.</p>
            </div>
          )}
        </section>
      )}

      {view === 'purchases' && (
        <section aria-labelledby="studio-purchase-records-title" className="studio-membership-panel">
          <header className="studio-membership-panel-heading">
            <div>
              <h2 id="studio-purchase-records-title">Article purchases</h2>
              <p>Read-only purchase history. Purchases and entitlements cannot be changed here.</p>
            </div>
          </header>
          <div className="studio-membership-filters">
            <label>
              <span>Status</span>
              <select
                onChange={(event) => changePurchaseStatus(event.target.value)}
                value={purchaseStatus}
              >
                {purchaseStatuses.map((status) => (
                  <option key={status.value} value={status.value}>{status.label}</option>
                ))}
              </select>
            </label>
          </div>
          {purchasesQuery.isLoading ? (
            <div className="studio-membership-loading" role="status">Loading article purchases…</div>
          ) : purchasesQuery.isError ? (
            <div className="studio-membership-empty" role="alert">
              <h3>Article purchases are unavailable.</h3>
              <p>{errorText(purchasesQuery.error)}</p>
              <button
                className="studio-membership-secondary"
                disabled={purchasesQuery.isFetching}
                onClick={() => void purchasesQuery.refetch()}
                type="button"
              >
                <RefreshCw aria-hidden="true" size={15} /> Try again
              </button>
            </div>
          ) : purchasePage?.results.length ? (
            <>
              <div className="studio-data-table-wrap">
                <table className="studio-data-table">
                  <caption className="sr-only">Article purchase records</caption>
                  <thead>
                    <tr>
                      <th scope="col">Reader</th>
                      <th scope="col">Article</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col">Transaction reference</th>
                      <th scope="col">Purchased</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchasePage.results.map((purchase) => (
                      <tr key={purchase.id}>
                        <td>
                          <strong>{membershipReaderLabel(purchase.reader.displayName, purchase.reader.email)}</strong>
                          <small>{purchase.reader.email}</small>
                        </td>
                        <td>{purchase.articleTitle}</td>
                        <td>{formatMembershipAmount(purchase.amount, purchase.currency)}</td>
                        <td>
                          <span className={`studio-membership-status is-${purchase.status.toLowerCase()}`}>
                            {membershipStatusLabel(purchase.status)}
                          </span>
                        </td>
                        <td><code>{purchase.transactionReference}</code></td>
                        <td>{formatMembershipDate(purchase.purchasedAt || purchase.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                count={purchasePage.count}
                page={page}
                totalPages={totalPages}
                onPageChange={setPage}
                disabled={purchasesQuery.isFetching}
              />
            </>
          ) : (
            <div className="studio-membership-empty">
              <h3>No article purchases match these filters.</h3>
              <p>Purchase records are created only by the verified payment workflow.</p>
            </div>
          )}
        </section>
      )}
    </section>
  )
}

function Pagination({
  count,
  page,
  totalPages,
  onPageChange,
  disabled,
}: {
  count: number
  page: number
  totalPages: number
  onPageChange: (page: number) => void
  disabled: boolean
}) {
  if (totalPages <= 1) {
    return <p className="studio-membership-result-count">{count} {count === 1 ? 'record' : 'records'}</p>
  }

  return (
    <nav aria-label="Record pages" className="studio-membership-pagination">
      <button
        className="studio-membership-secondary"
        disabled={page <= 1 || disabled}
        onClick={() => onPageChange(page - 1)}
        type="button"
      >
        <ChevronLeft aria-hidden="true" size={15} /> Previous
      </button>
      <span>Page {page} of {totalPages}</span>
      <button
        className="studio-membership-secondary"
        disabled={page >= totalPages || disabled}
        onClick={() => onPageChange(page + 1)}
        type="button"
      >
        Next <ChevronRight aria-hidden="true" size={15} />
      </button>
    </nav>
  )
}

export default StudioMembershipsPage
