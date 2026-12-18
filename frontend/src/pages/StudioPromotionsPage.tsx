import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Image,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import {
  useCreatePromotion,
  useCreatorPromotions,
  useUpdatePromotion,
} from '../features/promotions/promotionQueries'
import type {
  CreatorPromotion,
  PromotionPayload,
  PromotionStatus,
  PromotionType,
} from '../features/promotions/promotionTypes'
import './StudioPromotions.css'

const pageSize = 12

const promotionTypes: { value: PromotionType; label: string }[] = [
  { value: 'BOOK', label: 'Books and e-books' },
  { value: 'MERCHANDISE', label: 'Merchandise' },
  { value: 'COURSE', label: 'Courses and workshops' },
  { value: 'EVENT', label: 'Events and appearances' },
  { value: 'SERVICE', label: 'Services and consulting' },
  { value: 'PROJECT', label: 'Projects and collaborations' },
  { value: 'OTHER', label: 'Other' },
]

const statusLabels: Record<PromotionStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  INACTIVE: 'Inactive',
  ARCHIVED: 'Archived',
}

function formatDate(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

function formatPrice(price: string | null, currency: string) {
  if (price === null) return 'No price listed'
  const amount = Number(price)
  if (!Number.isFinite(amount)) return `${price} ${currency}`
  return `${currency} ${amount.toFixed(2)}`
}

function toLocalDateTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function PromotionForm({
  initialPromotion,
  isSaving,
  onCancel,
  onSave,
}: {
  initialPromotion: CreatorPromotion | null
  isSaving: boolean
  onCancel: () => void
  onSave: (payload: PromotionPayload) => Promise<void>
}) {
  const [title, setTitle] = useState(initialPromotion?.title ?? '')
  const [slug, setSlug] = useState(initialPromotion?.slug ?? '')
  const [description, setDescription] = useState(initialPromotion?.description ?? '')
  const [promotionType, setPromotionType] = useState<PromotionType>(
    initialPromotion?.promotionType ?? 'BOOK',
  )
  const [imageUrl, setImageUrl] = useState(initialPromotion?.imageUrl ?? '')
  const [destinationKind, setDestinationKind] = useState<'internal' | 'external'>(
    initialPromotion?.destinationUrl ? 'external' : 'internal',
  )
  const [destinationUrl, setDestinationUrl] = useState(
    initialPromotion?.destinationUrl ?? '',
  )
  const [destinationPath, setDestinationPath] = useState(
    initialPromotion?.destinationPath ?? '',
  )
  const [price, setPrice] = useState(initialPromotion?.price ?? '')
  const [currency, setCurrency] = useState(initialPromotion?.currency ?? 'USD')
  const [status, setStatus] = useState<PromotionStatus>(
    initialPromotion?.status ?? 'DRAFT',
  )
  const [minimumStart] = useState(() => toLocalDateTime(new Date().toISOString()))
  const [startAt, setStartAt] = useState(toLocalDateTime(initialPromotion?.startAt ?? null))
  const [endAt, setEndAt] = useState(toLocalDateTime(initialPromotion?.endAt ?? null))
  const [isFeatured, setIsFeatured] = useState(initialPromotion?.isFeatured ?? false)
  const [showOnHomepage, setShowOnHomepage] = useState(
    initialPromotion?.showOnHomepage ?? false,
  )
  const [showOnOffers, setShowOnOffers] = useState(
    initialPromotion?.showOnOffers ?? true,
  )
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaveError('')
    setFieldErrors({})

    if (status === 'PUBLISHED') {
      if (!destinationUrl.trim() && !destinationPath.trim()) {
        setFieldErrors({ destination: 'A published promotion needs a destination.' })
        return
      }
      if (!isFeatured && !showOnHomepage && !showOnOffers) {
        setFieldErrors({ placements: 'Choose at least one public placement.' })
        return
      }
    }

    if (startAt) {
      const startDate = new Date(startAt)
      if (Number.isNaN(startDate.getTime()) || startDate.getTime() <= Date.now()) {
        setFieldErrors({ start_at: 'Start date and time must be in the future.' })
        return
      }
    }
    if (startAt && endAt) {
      const startDate = new Date(startAt)
      const endDate = new Date(endAt)
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        setFieldErrors({ end_at: 'Choose a valid end date and time.' })
        return
      }
      if (endDate.getTime() <= startDate.getTime()) {
        setFieldErrors({
          end_at: 'The end date and time must be later than the start date and time.',
        })
        return
      }
      if (endDate.getTime() - startDate.getTime() < 60 * 60 * 1000) {
        setFieldErrors({
          end_at: 'End must be at least one hour after the start.',
        })
        return
      }
    }

    const requiresConfirmation = initialPromotion
      ? status !== initialPromotion.status &&
        ['PUBLISHED', 'INACTIVE', 'ARCHIVED'].includes(status)
      : status === 'PUBLISHED' || status === 'ARCHIVED'
    if (
      requiresConfirmation &&
      !window.confirm(`Change this promotion to ${statusLabels[status].toLowerCase()}?`)
    ) {
      return
    }

    const toIso = (value: string) => value ? new Date(value).toISOString() : null
    try {
      await onSave({
        title: title.trim(),
        slug: slug.trim(),
        description: description.trim(),
        promotionType,
        imageUrl: imageUrl.trim(),
        destinationUrl: destinationKind === 'external' ? destinationUrl.trim() : '',
        destinationPath: destinationKind === 'internal' ? destinationPath.trim() : '',
        price: price.trim() || null,
        currency: currency.trim().toUpperCase(),
        status,
        startAt: toIso(startAt),
        endAt: toIso(endAt),
        isFeatured,
        showOnHomepage,
        showOnOffers,
      })
    } catch (error) {
      if (error instanceof ApiError) {
        setSaveError(error.message)
        setFieldErrors(error.fieldErrors)
      } else if (error instanceof Error) {
        setSaveError(error.message)
      } else {
        throw error
      }
    }
  }

  return (
    <section aria-labelledby="promotion-form-title" className="studio-promotion-form-panel">
      <header className="studio-promotion-form-heading">
        <div>
          <span className="studio-eyebrow">{initialPromotion ? 'Edit offering' : 'New offering'}</span>
          <h2 id="promotion-form-title">
            {initialPromotion ? 'Promotion details' : 'Create a promotion'}
          </h2>
        </div>
        <button
          aria-label="Close promotion form"
          className="studio-promotion-close"
          onClick={onCancel}
          type="button"
        >
          <X aria-hidden="true" size={18} />
        </button>
      </header>

      <p className="studio-promotion-form-note">
        Promotions are creator-owned offers. Uploads and payment processing are not available here;
        use an existing image URL and a destination you control.
      </p>

      {saveError && <p className="studio-promotion-error" role="alert">{saveError}</p>}

      <form className="studio-promotion-form" onSubmit={(event) => void submit(event)}>
        <label className="studio-promotion-field">
          <span>Title <b aria-hidden="true">*</b></span>
          <input
            autoFocus
            maxLength={255}
            onChange={(event) => setTitle(event.target.value)}
            required
            value={title}
          />
          {fieldErrors.title && <small className="studio-promotion-field-error">{fieldErrors.title}</small>}
        </label>

        <label className="studio-promotion-field">
          <span>Slug <small>Optional; generated from the title if blank.</small></span>
          <input
            maxLength={255}
            onChange={(event) => setSlug(event.target.value)}
            pattern="[A-Za-z0-9_-]+"
            value={slug}
          />
          {fieldErrors.slug && <small className="studio-promotion-field-error">{fieldErrors.slug}</small>}
        </label>

        <label className="studio-promotion-field">
          <span>Promotion type</span>
          <select
            onChange={(event) => setPromotionType(event.target.value as PromotionType)}
            value={promotionType}
          >
            {promotionTypes.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
        </label>

        <label className="studio-promotion-field">
          <span>Description</span>
          <textarea
            onChange={(event) => setDescription(event.target.value)}
            rows={4}
            value={description}
          />
        </label>

        <label className="studio-promotion-field">
          <span>Image URL</span>
          <input
            maxLength={2048}
            onChange={(event) => setImageUrl(event.target.value)}
            type="url"
            value={imageUrl}
          />
          {fieldErrors.image_url && <small className="studio-promotion-field-error">{fieldErrors.image_url}</small>}
          <small>Use a publicly accessible HTTP or HTTPS image URL.</small>
        </label>

        <fieldset className="studio-promotion-fieldset">
          <legend>Destination</legend>
          <div className="studio-promotion-destination-kind">
            <label>
              <input
                checked={destinationKind === 'internal'}
                onChange={() => setDestinationKind('internal')}
                type="radio"
              />
              Internal publication path
            </label>
            <label>
              <input
                checked={destinationKind === 'external'}
                onChange={() => setDestinationKind('external')}
                type="radio"
              />
              External website
            </label>
          </div>
          {destinationKind === 'internal' ? (
            <label className="studio-promotion-field">
              <span>Internal path</span>
              <input
                maxLength={2048}
                onChange={(event) => setDestinationPath(event.target.value)}
                placeholder="/about"
                value={destinationPath}
              />
              {fieldErrors.destination_path && <small className="studio-promotion-field-error">{fieldErrors.destination_path}</small>}
            </label>
          ) : (
            <label className="studio-promotion-field">
              <span>External URL</span>
              <input
                maxLength={2048}
                onChange={(event) => setDestinationUrl(event.target.value)}
                placeholder="https://example.com/offer"
                type="url"
                value={destinationUrl}
              />
              {fieldErrors.destination_url && <small className="studio-promotion-field-error">{fieldErrors.destination_url}</small>}
            </label>
          )}
          {fieldErrors.destination && <small className="studio-promotion-field-error">{fieldErrors.destination}</small>}
        </fieldset>

        <fieldset className="studio-promotion-fieldset">
          <legend>Price (optional)</legend>
          <div className="studio-promotion-price-fields">
            <label className="studio-promotion-field">
              <span>Amount</span>
              <input
                min="0"
                onChange={(event) => setPrice(event.target.value)}
                step="0.01"
                type="number"
                value={price}
              />
              {fieldErrors.price && <small className="studio-promotion-field-error">{fieldErrors.price}</small>}
            </label>
            <label className="studio-promotion-field">
              <span>Currency</span>
              <input
                maxLength={3}
                onChange={(event) => setCurrency(event.target.value)}
                value={currency}
              />
              {fieldErrors.currency && <small className="studio-promotion-field-error">{fieldErrors.currency}</small>}
            </label>
          </div>
          <small>Listing a price does not process payments.</small>
        </fieldset>

        <label className="studio-promotion-field">
          <span>Publication status</span>
          <select
            onChange={(event) => setStatus(event.target.value as PromotionStatus)}
            value={status}
          >
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>

        <fieldset className="studio-promotion-fieldset">
          <legend>Public placements</legend>
          <div className="studio-promotion-placements">
            <label>
              <input
                checked={isFeatured}
                onChange={(event) => setIsFeatured(event.target.checked)}
                type="checkbox"
              />
              Featured promotion
            </label>
            <label>
              <input
                checked={showOnHomepage}
                onChange={(event) => setShowOnHomepage(event.target.checked)}
                type="checkbox"
              />
              Homepage cards
            </label>
            <label>
              <input
                checked={showOnOffers}
                onChange={(event) => setShowOnOffers(event.target.checked)}
                type="checkbox"
              />
              Offers page
            </label>
          </div>
          {fieldErrors.placements && <small className="studio-promotion-field-error">{fieldErrors.placements}</small>}
          {fieldErrors.show_on_offers && <small className="studio-promotion-field-error">{fieldErrors.show_on_offers}</small>}
        </fieldset>

        <div className="studio-promotion-date-fields">
          <label className="studio-promotion-field">
            <span>Start date <small>Optional</small></span>
            <input
              min={minimumStart}
              onChange={(event) => {
                const next = event.target.value
                setStartAt(next)
                if (endAt && next) {
                  const minEnd = new Date(
                    new Date(next).getTime() + 60 * 60 * 1000,
                  )
                  if (new Date(endAt).getTime() < minEnd.getTime()) {
                    setEndAt('')
                  }
                }
              }}
              type="datetime-local"
              value={startAt}
            />
            {fieldErrors.start_at && <small className="studio-promotion-field-error">{fieldErrors.start_at}</small>}
          </label>
          <label className="studio-promotion-field">
            <span>End date <small>Optional</small></span>
            <input
              min={
                startAt
                  ? toLocalDateTime(
                      new Date(
                        new Date(startAt).getTime() + 60 * 60 * 1000,
                      ).toISOString(),
                    )
                  : minimumStart
              }
              onChange={(event) => setEndAt(event.target.value)}
              type="datetime-local"
              value={endAt}
            />
            {fieldErrors.end_at && <small className="studio-promotion-field-error">{fieldErrors.end_at}</small>}
          </label>
        </div>

        <div className="studio-promotion-form-actions">
          <button
            className="studio-promotion-secondary"
            disabled={isSaving}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
          <button className="studio-promotion-primary" disabled={isSaving} type="submit">
            {isSaving && <LoaderCircle aria-hidden="true" className="studio-promotion-spin" size={16} />}
            {isSaving ? 'Saving…' : initialPromotion ? 'Save changes' : 'Create promotion'}
          </button>
        </div>
      </form>
    </section>
  )
}

function StudioPromotionsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<PromotionStatus | ''>('')
  const [promotionType, setPromotionType] = useState<PromotionType | ''>('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<CreatorPromotion | null | undefined>(undefined)
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const pageFilters = useMemo(
    () => ({
      search: search.trim() || undefined,
      status: status || undefined,
      promotionType: promotionType || undefined,
      page,
      pageSize,
    }),
    [page, promotionType, search, status],
  )
  const promotionsQuery = useCreatorPromotions(pageFilters)
  const createPromotion = useCreatePromotion()
  const updatePromotion = useUpdatePromotion()
  const promotions = promotionsQuery.data?.results ?? []
  const totalPages = Math.max(1, Math.ceil((promotionsQuery.data?.count ?? 0) / pageSize))
  const isSaving = createPromotion.isPending || updatePromotion.isPending

  async function savePromotion(payload: PromotionPayload) {
    setActionError('')
    setSuccessMessage('')
    if (editing) {
      await updatePromotion.mutateAsync({ id: editing.id, payload })
      setSuccessMessage('Promotion changes saved.')
    } else {
      await createPromotion.mutateAsync(payload)
      setSuccessMessage('Promotion created.')
    }
    setEditing(undefined)
  }

  async function changeStatus(promotion: CreatorPromotion, nextStatus: PromotionStatus) {
    const messages: Record<PromotionStatus, string> = {
      DRAFT: `Return “${promotion.title}” to draft?`,
      PUBLISHED: `Publish “${promotion.title}” on the selected placements?`,
      INACTIVE: `Deactivate “${promotion.title}”? It will no longer appear publicly.`,
      ARCHIVED: `Archive “${promotion.title}”? It will no longer appear publicly.`,
    }
    if (!window.confirm(messages[nextStatus])) return
    setActionError('')
    setSuccessMessage('')
    try {
      await updatePromotion.mutateAsync({
        id: promotion.id,
        payload: { status: nextStatus },
      })
      setSuccessMessage(`Promotion ${statusLabels[nextStatus].toLowerCase()}.`)
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'The promotion status could not be changed.',
      )
    }
  }

  function startCreate() {
    setSuccessMessage('')
    setEditing(null)
  }

  function startEdit(promotion: CreatorPromotion) {
    setSuccessMessage('')
    setEditing(promotion)
  }

  const formOpen = editing !== undefined

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-promotions-page">
      <header className="studio-page-heading studio-promotions-heading">
        <div>
          <span className="studio-eyebrow">Publication offers</span>
          <h1 id="studio-page-title">Promotions</h1>
          <p>Share books, events, services and other creator-owned offerings with readers.</p>
        </div>
        {!formOpen && (
          <button className="studio-promotion-primary" onClick={startCreate} type="button">
            <Plus aria-hidden="true" size={17} /> Create promotion
          </button>
        )}
      </header>

      <p className="studio-promotion-note">
        Future start dates control public visibility at request time; there is no background publishing service.
        View and click counts are request totals, not unique visitors or conversions.
      </p>

      {successMessage && <p className="studio-promotion-success" role="status">{successMessage}</p>}
      {actionError && <p className="studio-promotion-error" role="alert">{actionError}</p>}

      {formOpen && (
        <PromotionForm
          initialPromotion={editing}
          isSaving={isSaving}
          key={editing?.id ?? 'new'}
          onCancel={() => setEditing(undefined)}
          onSave={savePromotion}
        />
      )}

      {!formOpen && (
        <>
          <div aria-label="Promotion filters" className="studio-promotion-filters" role="group">
            <label className="studio-promotion-search">
              <span className="sr-only">Search promotions</span>
              <input
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="Search promotions"
                type="search"
                value={search}
              />
            </label>
            <label>
              <span>Status</span>
              <select
                onChange={(event) => {
                  setStatus(event.target.value as PromotionStatus | '')
                  setPage(1)
                }}
                value={status}
              >
                <option value="">All statuses</option>
                {Object.entries(statusLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Type</span>
              <select
                onChange={(event) => {
                  setPromotionType(event.target.value as PromotionType | '')
                  setPage(1)
                }}
                value={promotionType}
              >
                <option value="">All types</option>
                {promotionTypes.map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
            </label>
          </div>

          {promotionsQuery.isLoading ? (
            <div className="studio-promotion-state" role="status">
              <LoaderCircle aria-hidden="true" className="studio-promotion-spin" size={22} />
              Loading promotions…
            </div>
          ) : promotionsQuery.isError ? (
            <div className="studio-promotion-state is-error" role="alert">
              <h2>Promotions are unavailable.</h2>
              <p>
                {promotionsQuery.error instanceof ApiError
                  ? promotionsQuery.error.message
                  : 'The promotion service could not be reached.'}
              </p>
              <button
                className="studio-promotion-secondary"
                disabled={promotionsQuery.isFetching}
                onClick={() => void promotionsQuery.refetch()}
                type="button"
              >
                <RefreshCw aria-hidden="true" size={15} /> Try again
              </button>
            </div>
          ) : promotions.length === 0 ? (
            <div className="studio-promotion-state">
              <h2>{promotionsQuery.data?.count ? 'No promotions match these filters.' : 'No promotions yet.'}</h2>
              <p>
                {promotionsQuery.data?.count
                  ? 'Try another title, status or promotion type.'
                  : 'Create an offering to give readers a clear path to your books, events or other work.'}
              </p>
              {!promotionsQuery.data?.count && (
                <button className="studio-promotion-secondary" onClick={startCreate} type="button">
                  <Plus aria-hidden="true" size={16} /> Create promotion
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="studio-promotion-results">
                <span>{promotionsQuery.data?.count ?? 0} {promotionsQuery.data?.count === 1 ? 'promotion' : 'promotions'}</span>
                <span>View and click totals are not unique-visitor metrics.</span>
              </div>
              <div className="studio-promotion-list">
                {promotions.map((promotion) => {
                  const startDate = formatDate(promotion.startAt)
                  const endDate = formatDate(promotion.endAt)
                  return (
                    <article className="studio-promotion-card" key={promotion.id}>
                      {promotion.imageUrl ? (
                        <img alt="" className="studio-promotion-thumbnail" loading="lazy" src={promotion.imageUrl} />
                      ) : (
                        <div aria-hidden="true" className="studio-promotion-thumbnail studio-promotion-no-image">
                          <Image size={20} />
                        </div>
                      )}
                      <div className="studio-promotion-card-content">
                        <div className="studio-promotion-card-title">
                          <div>
                            <span className="studio-promotion-type">
                              {promotionTypes.find((type) => type.value === promotion.promotionType)?.label ?? 'Other'}
                            </span>
                            <h2>{promotion.title}</h2>
                          </div>
                          <span className={`studio-promotion-status is-${promotion.status.toLowerCase()}`}>
                            {statusLabels[promotion.status]}
                          </span>
                        </div>
                        <p className="studio-promotion-description">
                          {promotion.description || 'No description provided.'}
                        </p>
                        <div className="studio-promotion-meta">
                          <span>{formatPrice(promotion.price, promotion.currency)}</span>
                          {startDate && <span>Starts {startDate}</span>}
                          {endDate && <span>Ends {endDate}</span>}
                          <span>{promotion.viewCount} views · {promotion.clickCount} clicks</span>
                          {promotion.isExternalDestination && (
                            <span className="studio-promotion-external">
                              <ExternalLink aria-hidden="true" size={13} /> External destination
                            </span>
                          )}
                        </div>
                        <div className="studio-promotion-placement-list">
                          {promotion.isFeatured && <span>Featured</span>}
                          {promotion.showOnHomepage && <span>Homepage cards</span>}
                          {promotion.showOnOffers && <span>Offers page</span>}
                        </div>
                        <div className="studio-promotion-actions">
                          <button
                            className="studio-promotion-secondary"
                            onClick={() => startEdit(promotion)}
                            type="button"
                          >
                            <Pencil aria-hidden="true" size={14} /> Edit
                          </button>
                          {promotion.status === 'DRAFT' && (
                            <button
                              className="studio-promotion-secondary"
                              disabled={updatePromotion.isPending}
                              onClick={() => void changeStatus(promotion, 'PUBLISHED')}
                              type="button"
                            >
                              <Send aria-hidden="true" size={14} /> Publish
                            </button>
                          )}
                          {promotion.status === 'PUBLISHED' && (
                            <button
                              className="studio-promotion-secondary"
                              disabled={updatePromotion.isPending}
                              onClick={() => void changeStatus(promotion, 'INACTIVE')}
                              type="button"
                            >
                              Deactivate
                            </button>
                          )}
                          {promotion.status === 'INACTIVE' && (
                            <button
                              className="studio-promotion-secondary"
                              disabled={updatePromotion.isPending}
                              onClick={() => void changeStatus(promotion, 'PUBLISHED')}
                              type="button"
                            >
                              <Send aria-hidden="true" size={14} /> Reactivate
                            </button>
                          )}
                          {promotion.status !== 'ARCHIVED' && (
                            <button
                              className="studio-promotion-secondary is-destructive"
                              disabled={updatePromotion.isPending}
                              onClick={() => void changeStatus(promotion, 'ARCHIVED')}
                              type="button"
                            >
                              <Archive aria-hidden="true" size={14} /> Archive
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
              {totalPages > 1 && (
                <nav aria-label="Promotion pages" className="studio-promotion-pagination">
                  <button
                    className="studio-promotion-secondary"
                    disabled={page <= 1 || promotionsQuery.isFetching}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" size={16} /> Previous
                  </button>
                  <span>Page {page} of {totalPages}</span>
                  <button
                    className="studio-promotion-secondary"
                    disabled={page >= totalPages || promotionsQuery.isFetching}
                    onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                    type="button"
                  >
                    Next <ChevronRight aria-hidden="true" size={16} />
                  </button>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}

export default StudioPromotionsPage
