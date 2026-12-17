import {
  Archive,
  Download,
  FilePlus2,
  Pencil,
  RotateCcw,
  Save,
  Send,
  UserMinus,
} from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import {
  useAddStudioNewsletterSubscriber,
  useCreateStudioNewsletterDraft,
  useRemoveStudioNewsletterSubscriber,
  useSendStudioNewsletterDraft,
  useStudioNewsletterCampaigns,
  useStudioNewsletterDrafts,
  useStudioNewsletterSubscribers,
  useUpdateStudioNewsletterDraft,
} from '../features/studio/studioQueries'
import type {
  StudioNewsletterDraft,
  StudioNewsletterDraftPayload,
  StudioNewsletterSubscriber,
  StudioNewsletterSubscriberStatus,
} from '../features/studio/studioTypes'
import { formatMembershipDate } from '../features/memberships/membershipUtils'
import './StudioNewsletter.css'

const emptyDraft: StudioNewsletterDraftPayload = {
  title: '',
  subject: '',
  preheader: '',
  bodyText: '',
  status: 'DRAFT',
}

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Newsletter drafts are temporarily unavailable.'
}

function StudioNewsletterPage() {
  const [statusFilter, setStatusFilter] = useState<'DRAFT' | 'ARCHIVED' | ''>('')
  const [editingDraft, setEditingDraft] = useState<StudioNewsletterDraft | null>(null)
  const [values, setValues] = useState<StudioNewsletterDraftPayload>(emptyDraft)
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [subscriberStatus, setSubscriberStatus] =
    useState<StudioNewsletterSubscriberStatus>('ACTIVE')
  const [subscriberPage, setSubscriberPage] = useState(1)
  const [subscriberEmail, setSubscriberEmail] = useState('')
  const [subscriberError, setSubscriberError] = useState('')
  const [subscriberNotice, setSubscriberNotice] = useState('')
  const [campaignError, setCampaignError] = useState('')
  const [sendingDraftId, setSendingDraftId] = useState<number | null>(null)
  const draftsQuery = useStudioNewsletterDrafts(statusFilter)
  const subscribersQuery = useStudioNewsletterSubscribers(
    subscriberStatus,
    subscriberPage,
  )
  const campaignsQuery = useStudioNewsletterCampaigns()
  const createDraft = useCreateStudioNewsletterDraft()
  const updateDraft = useUpdateStudioNewsletterDraft()
  const addSubscriberMutation = useAddStudioNewsletterSubscriber()
  const removeSubscriber = useRemoveStudioNewsletterSubscriber()
  const sendDraft = useSendStudioNewsletterDraft()
  const saving = createDraft.isPending || updateDraft.isPending
  const campaignDraftIds = new Set(
    campaignsQuery.data?.results.map((campaign) => campaign.draft) ?? [],
  )

  function startCreate() {
    setEditingDraft(null)
    setValues(emptyDraft)
    setFormError('')
    setNotice('')
  }

  function startEdit(draft: StudioNewsletterDraft) {
    setEditingDraft(draft)
    setValues({
      title: draft.title,
      subject: draft.subject,
      preheader: draft.preheader,
      bodyText: draft.bodyText,
      status: draft.status,
    })
    setFormError('')
    setNotice('')
  }

  async function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    setNotice('')
    const payload = {
      ...values,
      title: values.title.trim(),
      subject: values.subject.trim(),
      preheader: values.preheader.trim(),
      bodyText: values.bodyText.trim(),
    }
    try {
      if (editingDraft) {
        await updateDraft.mutateAsync({ id: editingDraft.id, payload })
        setNotice('Newsletter draft updated.')
      } else {
        await createDraft.mutateAsync(payload)
        setNotice('Newsletter draft saved.')
      }
      setEditingDraft(null)
      setValues(emptyDraft)
    } catch (error) {
      setFormError(errorText(error))
    }
  }

  async function changeDraftStatus(draft: StudioNewsletterDraft) {
    const nextStatus = draft.status === 'DRAFT' ? 'ARCHIVED' : 'DRAFT'
    setNotice('')
    setFormError('')
    try {
      await updateDraft.mutateAsync({
        id: draft.id,
        payload: { status: nextStatus },
      })
      setNotice(nextStatus === 'ARCHIVED' ? 'Draft archived.' : 'Draft restored.')
      if (editingDraft?.id === draft.id) {
        setEditingDraft({ ...draft, status: nextStatus })
        setValues((current) => ({ ...current, status: nextStatus }))
      }
    } catch (error) {
      setFormError(errorText(error))
    }
  }

  async function addSubscriber(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubscriberError('')
    setSubscriberNotice('')
    try {
      await addSubscriberMutation.mutateAsync(subscriberEmail.trim())
      setSubscriberEmail('')
      setSubscriberNotice('Opt-in confirmation sent. The address is not subscribed until confirmed.')
    } catch (error) {
      setSubscriberError(errorText(error))
    }
  }

  async function removeSubscriberRecord(subscriber: StudioNewsletterSubscriber) {
    if (!window.confirm(`Unsubscribe ${subscriber.email} from future campaigns?`)) return
    setSubscriberError('')
    setSubscriberNotice('')
    try {
      await removeSubscriber.mutateAsync(subscriber.id)
      setSubscriberNotice(`${subscriber.email} was unsubscribed.`)
    } catch (error) {
      setSubscriberError(errorText(error))
    }
  }

  async function sendDraftNow(draft: StudioNewsletterDraft) {
    if (!window.confirm(
      `Send "${draft.subject}" to the currently confirmed newsletter subscribers?`,
    )) return
    setCampaignError('')
    setNotice('')
    setSendingDraftId(draft.id)
    try {
      const campaign = await sendDraft.mutateAsync(draft.id)
      setNotice(
        `Campaign ${campaign.status.toLowerCase()}: ${campaign.acceptedCount} accepted by the email provider, ${campaign.failedCount} failed.`,
      )
    } catch (error) {
      setCampaignError(errorText(error))
    } finally {
      setSendingDraftId(null)
    }
  }

  function statusLabel(status: string) {
    return status.toLowerCase().replaceAll('_', ' ')
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-newsletter-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Publication updates</span>
        <h1 id="studio-page-title">Newsletter</h1>
        <p>
          Manage opt-in subscribers, prepare messages, preview copy and send
          campaigns through the configured email service.
        </p>
      </header>

      <aside className="studio-newsletter-notice">
        <strong>Email provider acceptance is not inbox delivery.</strong>
        <span>
          Subscribers must confirm by email. Campaigns go only to confirmed
          addresses. The platform records whether the provider accepted each
          message; SMTP does not report inbox delivery or bounces.
        </span>
      </aside>

      {notice && <p className="studio-newsletter-success" role="status">{notice}</p>}
      {campaignError && <p className="studio-membership-error" role="alert">{campaignError}</p>}

      <div className="studio-newsletter-grid">
        <section aria-labelledby="studio-newsletter-drafts-title">
          <div className="studio-newsletter-list-heading">
            <div>
              <span className="studio-eyebrow">Saved copy</span>
              <h2 id="studio-newsletter-drafts-title">Drafts</h2>
            </div>
            <label htmlFor="studio-newsletter-status">
              <span className="sr-only">Draft status</span>
              <select
                id="studio-newsletter-status"
                onChange={(event) => setStatusFilter(event.target.value as 'DRAFT' | 'ARCHIVED' | '')}
                value={statusFilter}
              >
                <option value="">All drafts</option>
                <option value="DRAFT">Draft</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </label>
          </div>

          {draftsQuery.isPending && <p className="studio-reader-state" role="status">Loading drafts…</p>}
          {draftsQuery.isError && (
            <p className="studio-reader-state studio-reader-error" role="alert">
              {errorText(draftsQuery.error)}
            </p>
          )}
          {draftsQuery.data && (
            draftsQuery.data.results.length ? (
              <ul className="studio-newsletter-list">
                {draftsQuery.data.results.map((draft) => {
                  const wasSent = campaignDraftIds.has(draft.id)
                  return (
                    <li className={editingDraft?.id === draft.id ? 'is-selected' : ''} key={draft.id}>
                      <div>
                        <strong>{draft.title}</strong>
                        <span>{draft.subject}</span>
                        <small>Updated {formatMembershipDate(draft.updatedAt)}</small>
                        {wasSent && <small>Sent once; this copy is locked.</small>}
                      </div>
                      <div className="studio-newsletter-list-actions">
                        {draft.status === 'DRAFT' && !wasSent && (
                          <button
                            aria-label={`Send ${draft.title} to confirmed subscribers`}
                            disabled={
                              sendingDraftId !== null
                              || !subscribersQuery.data?.count
                            }
                            onClick={() => { void sendDraftNow(draft) }}
                            type="button"
                          >
                            {sendingDraftId === draft.id
                              ? 'Sending…'
                              : <Send aria-hidden="true" size={14} />}
                          </button>
                        )}
                        <button
                          aria-label={`Edit ${draft.title}`}
                          disabled={wasSent}
                          onClick={() => startEdit(draft)}
                          type="button"
                        >
                          <Pencil aria-hidden="true" size={14} />
                        </button>
                        <button
                          aria-label={`${draft.status === 'DRAFT' ? 'Archive' : 'Restore'} ${draft.title}`}
                          disabled={updateDraft.isPending || wasSent}
                          onClick={() => { void changeDraftStatus(draft) }}
                          type="button"
                        >
                          {draft.status === 'DRAFT'
                            ? <Archive aria-hidden="true" size={14} />
                            : <RotateCcw aria-hidden="true" size={14} />}
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="studio-reader-state">No newsletter drafts have been saved.</p>
            )
          )}
          <button className="studio-membership-secondary" onClick={startCreate} type="button">
            <FilePlus2 aria-hidden="true" size={15} /> New draft
          </button>
        </section>

        <section aria-labelledby="studio-newsletter-editor-title" className="studio-newsletter-editor">
          <header>
            <div>
              <span className="studio-eyebrow">Copy editor</span>
              <h2 id="studio-newsletter-editor-title">
                {editingDraft ? 'Edit draft' : 'New draft'}
              </h2>
            </div>
            {editingDraft && (
              <span className={`studio-membership-status is-${editingDraft.status.toLowerCase()}`}>
                {editingDraft.status.toLowerCase()}
              </span>
            )}
          </header>
          {formError && <p className="studio-membership-error" role="alert">{formError}</p>}
          <form onSubmit={(event) => { void submitDraft(event) }}>
            <label>
              Draft name
              <input
                maxLength={200}
                onChange={(event) => setValues((current) => ({ ...current, title: event.target.value }))}
                required
                value={values.title}
              />
            </label>
            <label>
              Email subject
              <input
                maxLength={200}
                onChange={(event) => setValues((current) => ({ ...current, subject: event.target.value }))}
                required
                value={values.subject}
              />
            </label>
            <label>
              Preheader <span>(optional)</span>
              <input
                maxLength={250}
                onChange={(event) => setValues((current) => ({ ...current, preheader: event.target.value }))}
                value={values.preheader}
              />
            </label>
            <label>
              Newsletter text
              <textarea
                maxLength={20000}
                onChange={(event) => setValues((current) => ({ ...current, bodyText: event.target.value }))}
                required
                rows={10}
                value={values.bodyText}
              />
            </label>
            <button className="studio-membership-primary" disabled={saving} type="submit">
              <Save aria-hidden="true" size={15} /> {saving ? 'Saving…' : 'Save draft'}
            </button>
          </form>
          <details className="studio-newsletter-preview">
            <summary>Preview message</summary>
            <article>
              <h3>{values.subject || 'Email subject'}</h3>
              {values.preheader && <p>{values.preheader}</p>}
              <pre>{values.bodyText || 'Newsletter text will appear here.'}</pre>
            </article>
          </details>
        </section>
      </div>

      <section aria-labelledby="studio-newsletter-subscribers-title">
        <header className="studio-newsletter-list-heading">
          <div>
            <span className="studio-eyebrow">Confirmed audience</span>
            <h2 id="studio-newsletter-subscribers-title">
              Subscribers ({subscribersQuery.data?.count ?? 0})
            </h2>
          </div>
          <div className="studio-newsletter-list-actions">
            <label htmlFor="studio-newsletter-subscriber-status">
              <span className="sr-only">Subscriber status</span>
              <select
                id="studio-newsletter-subscriber-status"
                onChange={(event) => {
                  setSubscriberStatus(
                    event.target.value as StudioNewsletterSubscriberStatus,
                  )
                  setSubscriberPage(1)
                }}
                value={subscriberStatus}
              >
                <option value="ACTIVE">Confirmed</option>
                <option value="">All statuses</option>
                <option value="PENDING">Pending</option>
                <option value="UNSUBSCRIBED">Unsubscribed</option>
              </select>
            </label>
            <a
              aria-label="Export newsletter subscribers as CSV"
              className="studio-membership-secondary"
              href="/api/v1/studio/newsletter/subscribers/export/"
            >
              <Download aria-hidden="true" size={15} /> Export CSV
            </a>
          </div>
        </header>
        {subscriberError && <p className="studio-membership-error" role="alert">{subscriberError}</p>}
        {subscriberNotice && <p className="studio-newsletter-success" role="status">{subscriberNotice}</p>}
        {subscribersQuery.isPending && <p role="status">Loading subscribers…</p>}
        {subscribersQuery.isError && (
          <p className="studio-membership-error" role="alert">
            {errorText(subscribersQuery.error)}
          </p>
        )}
        {subscribersQuery.data && (
          subscribersQuery.data.results.length ? (
            <ul className="studio-newsletter-list">
              {subscribersQuery.data.results.map((subscriber) => (
                <li key={subscriber.id}>
                  <div>
                    <strong>{subscriber.email}</strong>
                    <span>{statusLabel(subscriber.status)}</span>
                    <small>
                      {subscriber.confirmedAt
                        ? `Confirmed ${formatMembershipDate(subscriber.confirmedAt)}`
                        : `Requested ${formatMembershipDate(subscriber.requestedAt)}`}
                    </small>
                  </div>
                  {subscriber.status !== 'UNSUBSCRIBED' && (
                    <button
                      aria-label={`Unsubscribe ${subscriber.email}`}
                      disabled={removeSubscriber.isPending}
                      onClick={() => { void removeSubscriberRecord(subscriber) }}
                      type="button"
                    >
                      <UserMinus aria-hidden="true" size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="studio-reader-state">No subscribers match this filter.</p>
          )
        )}
        {subscribersQuery.data && (
          <div className="studio-newsletter-list-actions">
            <button
              className="studio-membership-secondary"
              disabled={!subscribersQuery.data.previous || subscribersQuery.isFetching}
              onClick={() => setSubscriberPage((page) => page - 1)}
              type="button"
            >
              Previous
            </button>
            <button
              className="studio-membership-secondary"
              disabled={!subscribersQuery.data.next || subscribersQuery.isFetching}
              onClick={() => setSubscriberPage((page) => page + 1)}
              type="button"
            >
              Next
            </button>
          </div>
        )}
        <form className="studio-newsletter-add-form" onSubmit={(event) => { void addSubscriber(event) }}>
          <label htmlFor="studio-newsletter-add-email">
            Send an opt-in confirmation
          </label>
          <input
            autoComplete="email"
            id="studio-newsletter-add-email"
            onChange={(event) => setSubscriberEmail(event.target.value)}
            required
            type="email"
            value={subscriberEmail}
          />
          <button
            className="studio-membership-secondary"
            disabled={addSubscriberMutation.isPending}
            type="submit"
          >
            {addSubscriberMutation.isPending ? 'Sending…' : 'Request opt-in'}
          </button>
        </form>
      </section>

      <section aria-labelledby="studio-newsletter-campaigns-title">
        <header className="studio-newsletter-list-heading">
          <div>
            <span className="studio-eyebrow">Send history</span>
            <h2 id="studio-newsletter-campaigns-title">Campaigns</h2>
          </div>
        </header>
        {campaignsQuery.isPending && <p role="status">Loading campaigns…</p>}
        {campaignsQuery.isError && (
          <p className="studio-membership-error" role="alert">
            {errorText(campaignsQuery.error)}
          </p>
        )}
        {campaignsQuery.data && (
          campaignsQuery.data.results.length ? (
            <ul className="studio-newsletter-list">
              {campaignsQuery.data.results.map((campaign) => (
                <li key={campaign.id}>
                  <div>
                    <strong>{campaign.draftTitle}</strong>
                    <span>{statusLabel(campaign.status)}</span>
                    <small>
                      {campaign.acceptedCount} accepted by provider of {campaign.recipientCount};
                      {' '}{campaign.failedCount} failed
                    </small>
                    <small>Started {formatMembershipDate(campaign.createdAt)}</small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="studio-reader-state">No newsletter campaigns have been sent.</p>
          )
        )}
      </section>
    </section>
  )
}

export default StudioNewsletterPage
