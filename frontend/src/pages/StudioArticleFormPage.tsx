import {
  ArrowLeft,
  Check,
  ChevronDown,
  Eye,
  LoaderCircle,
  Save,
  Send,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import ArticleContentEditor from '../features/articles/components/ArticleContentEditor'
import {
  useCategories,
  useCreateArticle,
  useCreatorArticle,
  useTags,
  useUpdateArticle,
} from '../features/articles/articleQueries'
import type {
  ArticleAccessType,
  ArticleBlock,
  ArticleCreatePayload,
  ArticleDetailEntry,
  ArticlePublicationStatus,
  ArticleUpdatePayload,
} from '../features/articles/articleTypes'
import { withArticleBlockIds } from '../features/articles/articleContentUtils'
import { editorialPhotos } from '../features/articles/photos'
import { ApiError } from '../features/auth/apiClient'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import {
  formatMembershipAmount,
  formatMembershipDate,
} from '../features/memberships/membershipUtils'
import './StudioArticles.css'

type AccessMode = 'FREE' | 'PAID'
type AccessPeriod = '7' | '30' | '90' | 'lifetime'

const PURCHASABLE_ACCESS_TYPES: ArticleAccessType[] = [
  'METERED_PREVIEW',
  'ONE_TIME_PURCHASE',
  'MEMBER_OR_PURCHASE',
]

const accessTypeLabels: Record<ArticleAccessType, string> = {
  FREE: 'Free',
  REGISTERED: 'Registered readers',
  METERED_PREVIEW: 'Metered preview',
  ONE_TIME_PURCHASE: 'One-time purchase',
  MEMBERS_ONLY: 'Members only',
  MEMBER_OR_PURCHASE: 'Members or individual purchase',
}

const statusOptions: Array<{ value: ArticlePublicationStatus; label: string }> = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'ARCHIVED', label: 'Archived' },
]

const coverImageOptions = Object.entries(editorialPhotos).map(([key, photo]) => ({
  label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()),
  value: photo.src,
  caption: photo.alt,
  attribution: `Photo by ${photo.photographer}`,
}))

function toDateTimeLocal(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function fromDateTimeLocal(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function periodFromDuration(duration: number | null | undefined): AccessPeriod {
  if (duration === 7 || duration === 30 || duration === 90) return String(duration) as AccessPeriod
  return 'lifetime'
}

function blocksHaveBody(blocks: ArticleBlock[]) {
  return blocks.some(
    (block) =>
      block.type === 'image'
      || ('text' in block && Boolean(block.text.trim()))
      || (block.type === 'list' && block.items.some((item) => item.trim())),
  )
}

function contentWordCount(blocks: ArticleBlock[]) {
  const words: string[] = []
  for (const block of blocks) {
    if ('text' in block) words.push(...block.text.trim().split(/\s+/).filter(Boolean))
    else if (block.type === 'list') {
      for (const item of block.items) words.push(...item.trim().split(/\s+/).filter(Boolean))
    } else if (block.type === 'image' && block.caption) {
      words.push(...block.caption.trim().split(/\s+/).filter(Boolean))
    }
  }
  return words.length
}

function ArticleFormLoading() {
  return (
    <div className="studio-article-loading" role="status" aria-live="polite">
      <LoaderCircle aria-hidden="true" className="studio-spin" size={22} />
      Loading article…
    </div>
  )
}

function StudioArticleFormPage() {
  const { id: routeId } = useParams()
  const parsedId = routeId ? Number(routeId) : undefined
  const id = parsedId && Number.isSafeInteger(parsedId) && parsedId > 0
    ? parsedId
    : undefined
  const articleQuery = useCreatorArticle(id)

  if (routeId && !id) {
    return (
      <section className="studio-section-page" role="alert">
        <h1>Article not found.</h1>
        <Link className="studio-back-link" to="/studio/articles">
          <ArrowLeft aria-hidden="true" size={15} /> Back to articles
        </Link>
      </section>
    )
  }

  if (id && articleQuery.isLoading) return <ArticleFormLoading />

  if (id && (articleQuery.isError || !articleQuery.data)) {
    return (
      <section className="studio-section-page studio-article-error-panel" role="alert">
        <h1>Unable to load this article.</h1>
        <p>
          {articleQuery.error instanceof Error
            ? articleQuery.error.message
            : 'The article could not be found or loaded.'}
        </p>
        <button
          className="studio-secondary-action"
          onClick={() => void articleQuery.refetch()}
          type="button"
        >
          <ArrowLeft aria-hidden="true" size={15} /> Try again
        </button>
      </section>
    )
  }

  return <ArticleEditor article={articleQuery.data} key={id ?? 'new'} />
}

function ArticleEditor({ article }: { article?: ArticleDetailEntry }) {
  const navigate = useNavigate()
  const location = useLocation()
  const createArticle = useCreateArticle()
  const updateArticle = useUpdateArticle()
  const categoriesQuery = useCategories()
  const tagsQuery = useTags()

  const [title, setTitle] = useState(article?.title ?? '')
  const [subtitle, setSubtitle] = useState(article?.subtitle ?? '')
  const [slug, setSlug] = useState(article?.slug ?? '')
  const [category, setCategory] = useState(article?.category.slug ?? '')
  const [tags, setTags] = useState<string[]>(() => article?.tags.map((tag) => tag.slug) ?? [])
  const [featuredImageUrl, setFeaturedImageUrl] = useState(article?.featured_image_url ?? '')
  const [imageCaption, setImageCaption] = useState(article?.image_caption ?? '')
  const [imageAttribution, setImageAttribution] = useState(article?.image_attribution ?? '')
  const [seoTitle, setSeoTitle] = useState(article?.seo_title ?? '')
  const [seoDescription, setSeoDescription] = useState(article?.seo_description ?? '')
  const [seoImageUrl, setSeoImageUrl] = useState(article?.seo_image_url ?? '')
  const [uploadingSeoImage, setUploadingSeoImage] = useState(false)
  const [isFeatured, setIsFeatured] = useState(article?.is_featured ?? false)
  const [status, setStatus] = useState<ArticlePublicationStatus>(article?.status ?? 'DRAFT')
  const [accessType, setAccessType] = useState<ArticleAccessType>(article?.access_type ?? 'FREE')
  const [price, setPrice] = useState(article?.price ? String(Number(article.price)) : '')
  const [accessPeriod, setAccessPeriod] = useState<AccessPeriod>(
    periodFromDuration(article?.access_duration_days),
  )
  const [scheduledAt, setScheduledAt] = useState<string | null>(article?.scheduled_at ?? null)
  const [previewBoundary, setPreviewBoundary] = useState(article?.preview_boundary ?? '')
  const [requiredMembershipPlan] = useState(article?.required_membership_plan ?? '')
  const [content, setContent] = useState<ArticleBlock[]>(() =>
    withArticleBlockIds(article?.content ?? []),
  )
  const [freeConfirm, setFreeConfirm] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [successMessage, setSuccessMessage] = useState(
    () => (location.state as { studioNotice?: string } | null)?.studioNotice ?? '',
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [isSaving, setIsSaving] = useState(false)
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    article ? 'saved' : 'idle',
  )
  const submitLock = useRef(false)
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const snapshotRef = useRef('')

  const accessMode: AccessMode = accessType === 'FREE' ? 'FREE' : 'PAID'
  const isPurchasable = PURCHASABLE_ACCESS_TYPES.includes(accessType)
  const isLegacyPaidRule = accessMode === 'PAID' && !isPurchasable
  const wasPaid = Boolean(article && article.access_type !== 'FREE')
  const paidToFree = wasPaid && accessMode === 'FREE'
  const priceChanged = Boolean(
    article
    && wasPaid
    && accessMode === 'PAID'
    && isPurchasable
    && article.price !== null
    && article.price !== undefined
    && Number(price) !== Number(article.price),
  )

  const wordCount = useMemo(() => contentWordCount(content), [content])
  const readTime = Math.max(1, Math.round(wordCount / 200))

  function changeContent(nextContent: ArticleBlock[]) {
    const blocks = withArticleBlockIds(nextContent)
    setContent(blocks)
    setPreviewBoundary((current) => {
      if (current && blocks.some((block) => block.id === current)) return current
      return blocks[0]?.id ?? ''
    })
  }

  function changeAccessMode(mode: AccessMode) {
    if (mode === 'FREE') {
      setAccessType('FREE')
      setPrice('')
      setAccessPeriod('lifetime')
      setFreeConfirm(false)
      return
    }
    if (!PURCHASABLE_ACCESS_TYPES.includes(accessType)) {
      setAccessType('ONE_TIME_PURCHASE')
    }
    setPrice((current) => current || '')
  }

  function enabledCategoryError() {
    if (!category) return 'Choose a category.'
    return ''
  }

  function validate(forStatus: ArticlePublicationStatus) {
    const errors: Record<string, string> = {}
    if (!title.trim()) errors.title = 'Enter an article title.'
    const categoryError = enabledCategoryError()
    if (categoryError) errors.category = categoryError
    if (isPurchasable) {
      const trimmed = price.trim()
      const numeric = Number(trimmed)
      if (!trimmed || !Number.isFinite(numeric)) {
        errors.price = 'Enter a price in shillings.'
      } else if (!Number.isInteger(numeric)) {
        errors.price = 'Enter a whole number of shillings, with no cents.'
      } else if (numeric < 10) {
        errors.price = 'The minimum price is KES 10.'
      }
    }
    if (forStatus === 'SCHEDULED') {
      if (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now()) {
        errors.scheduledAt = 'Choose a future publication date and time.'
      }
    }
    if (
      (forStatus === 'PUBLISHED' || forStatus === 'SCHEDULED')
      && !blocksHaveBody(content)
    ) {
      errors.content = 'Write the story before publishing or scheduling it.'
    }
    if (paidToFree && !freeConfirm) {
      errors.freeConfirm = 'Confirm that new readers will get this story for free.'
    }
    return errors
  }

  function buildPayload(forStatus: ArticlePublicationStatus): ArticleCreatePayload {
    const firstBlockId = content[0]?.id ?? ''
    const boundaryValid = previewBoundary
      && content.some((block) => block.id === previewBoundary)
    return {
      title: title.trim(),
      subtitle,
      content,
      featuredImageUrl: featuredImageUrl.trim(),
      imageCaption,
      imageAttribution,
      category,
      tags,
      status: forStatus,
      accessType,
      price: isPurchasable ? price.trim() : null,
      currency: 'KES',
      accessDurationDays: isPurchasable
        ? accessPeriod === 'lifetime'
          ? null
          : Number(accessPeriod)
        : null,
      seoTitle,
      seoDescription,
      seoImageUrl,
      scheduledAt: forStatus === 'SCHEDULED' ? scheduledAt : null,
      isFeatured,
      previewBoundary: accessType === 'FREE'
        ? ''
        : boundaryValid
          ? previewBoundary
          : firstBlockId,
      requiredMembershipPlan:
        accessType === 'MEMBERS_ONLY' || accessType === 'MEMBER_OR_PURCHASE'
          ? requiredMembershipPlan || null
          : null,
      ...(article ? { slug: slug.trim() } : {}),
    }
  }

  useEffect(() => {
    snapshotRef.current = JSON.stringify(buildPayload(status))
    // Only on first load of this editor instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const currentPayload = buildPayload(status)
  const currentSnapshot = JSON.stringify(currentPayload)
  const isDirty = currentSnapshot !== snapshotRef.current

  useEffect(() => {
    if (!isDirty) return undefined
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty])

  // Autosave only for stories that already exist; new stories save on command.
  useEffect(() => {
    if (!article || !isDirty || isSaving || !title.trim()) return undefined
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    const payload = buildPayload(status)
    autosaveTimer.current = setTimeout(() => {
      setAutosaveState('saving')
      updateArticle.mutateAsync({ id: article.id, payload })
        .then(() => {
          snapshotRef.current = JSON.stringify(payload)
          setAutosaveState('saved')
        })
        .catch(() => {
          setAutosaveState('error')
        })
    }, 2500)
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSnapshot, article, isSaving])

  async function save(forStatus: ArticlePublicationStatus) {
    if (submitLock.current) return
    setSubmitError('')
    setSuccessMessage('')
    setFieldErrors({})
    const errors = validate(forStatus)
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setSubmitError('Check the highlighted fields before saving.')
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(
          '[aria-invalid="true"], .studio-form-field-error',
        )
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      })
      return
    }
    submitLock.current = true
    setIsSaving(true)
    const payload = buildPayload(forStatus)
    try {
      if (article) {
        const result = await updateArticle.mutateAsync({
          id: article.id,
          payload: payload as ArticleUpdatePayload,
        })
        snapshotRef.current = JSON.stringify(payload)
        setAutosaveState('saved')
        if (result?.slug) setSlug(result.slug)
        setSuccessMessage(forStatus === 'PUBLISHED' ? 'Article published.' : forStatus === 'SCHEDULED' ? 'Article scheduled.' : 'Article saved.')
      } else {
        const created = await createArticle.mutateAsync(payload)
        snapshotRef.current = JSON.stringify(payload)
        setAutosaveState('saved')
        const notice = forStatus === 'PUBLISHED' ? 'Article published.' : forStatus === 'SCHEDULED' ? 'Article scheduled.' : 'Article saved.'
        if (created?.id) navigate(`/studio/articles/${created.id}/edit`, { state: { studioNotice: notice } })
        else navigate('/studio/articles', { state: { studioNotice: notice } })
      }
    } catch (error) {
      if (error instanceof ApiError) {
        const mapped: Record<string, string> = {}
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          mapped[field.replace(/_([a-z])/g, (_m, letter: string) => letter.toUpperCase())] = message
        }
        setFieldErrors(mapped)
        setSubmitError(
          Object.keys(error.fieldErrors).length > 0
            ? 'The article could not be saved. Review the field errors.'
            : error.message,
        )
      } else {
        setSubmitError(error instanceof Error ? error.message : 'The article could not be saved.')
      }
    } finally {
      submitLock.current = false
      setIsSaving(false)
    }
  }

  const saving = isSaving || createArticle.isPending || updateArticle.isPending
  const previewHref = article?.slug ? `/articles/${encodeURIComponent(article.slug)}` : ''
  const primaryLabel = status === 'SCHEDULED'
    ? 'Schedule article'
    : status === 'PUBLISHED'
      ? article?.status === 'PUBLISHED' ? 'Update published story' : 'Publish article'
      : status === 'ARCHIVED'
        ? 'Archive article'
        : 'Save draft'
  const autosaveLabel = isSaving || autosaveState === 'saving'
    ? 'Saving…'
    : autosaveState === 'saved'
      ? 'Saved'
      : autosaveState === 'error'
        ? 'Autosave failed'
        : 'Not saved yet'
  const earnings = article?.total_earnings ?? '0.00'
  const buyers = article?.buyers_count ?? 0

  return (
    <section
      aria-labelledby="studio-page-title"
      className="studio-section-page studio-article-form-page studio-editor-v2"
    >
      <Link className="studio-back-link" to="/studio/articles">
        <ArrowLeft aria-hidden="true" size={15} /> Back to articles
      </Link>

      <header className="studio-editor-topbar">
        <div>
          <span className="studio-eyebrow">{article ? 'Edit story' : 'New story'}</span>
          <h1 id="studio-page-title">{article ? title || 'Untitled story' : 'Write a story'}</h1>
        </div>
        <div className="studio-editor-topbar-actions">
          <span
            aria-live="polite"
            className={`studio-editor-save-state is-${autosaveState}`}
            role="status"
          >
            {autosaveState === 'saved' && <Check aria-hidden="true" size={14} />}
            {autosaveLabel}
          </span>
          {article && article.status === 'PUBLISHED' && (
            <a
              className="studio-secondary-action"
              href={previewHref}
              rel="noreferrer"
              target="_blank"
            >
              <Eye aria-hidden="true" size={16} /> Preview
            </a>
          )}
        </div>
      </header>

      {article && (
        <div className="studio-editor-status-strip">
          <span className={`studio-article-status is-${String(article.status).toLowerCase()}`}>
            {String(article.status).toLowerCase()}
          </span>
          <span><strong>Buyers:</strong> {buyers}</span>
          <span>
            <strong>Total earnings:</strong> {formatMembershipAmount(earnings, 'KES')}
          </span>
          <span><strong>Last edited:</strong> {formatMembershipDate(article.updated_at)}</span>
        </div>
      )}

      <StudioSuccessNotice
        notice={
          successMessage
            ? {
                message: successMessage,
                actions: successMessage === 'Article published.' && article?.slug
                  ? [{ label: 'View article', to: `/articles/${encodeURIComponent(article.slug)}` }]
                  : undefined,
              }
            : null
        }
        onDismiss={() => setSuccessMessage('')}
      />

      {submitError && (
        <div className="studio-article-error" role="alert">
          <strong>{submitError}</strong>
          {Object.entries(fieldErrors).map(([field, message]) => (
            <p key={field}>{field}: {message}</p>
          ))}
        </div>
      )}

      <form
        className="studio-article-form studio-editor-layout"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save(status)
        }}
      >
        <div className="studio-editor-main">
          <label className="studio-form-field studio-editor-title-field">
            <span>Title <b aria-hidden="true">*</b></span>
            <input
              aria-describedby={fieldErrors.title ? 'studio-title-error' : undefined}
              aria-invalid={Boolean(fieldErrors.title)}
              maxLength={255}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Give your story a clear title"
              required
              value={title}
            />
            {fieldErrors.title && (
              <small className="studio-field-error" id="studio-title-error">{fieldErrors.title}</small>
            )}
          </label>

          <section aria-labelledby="studio-cover-title" className="studio-editor-cover">
            <h2 id="studio-cover-title">Cover image</h2>
            {featuredImageUrl ? (
              <img
                alt=""
                className="studio-editor-cover-preview"
                src={featuredImageUrl}
              />
            ) : (
              <div className="studio-editor-cover-empty">No cover image selected</div>
            )}
            <div className="studio-editor-cover-fields">
              <label className="studio-form-field">
                <span>Choose an image from the editorial library</span>
                <select
                  onChange={(event) => {
                    const selected = coverImageOptions.find(
                      (option) => option.value === event.target.value,
                    )
                    if (selected) {
                      setFeaturedImageUrl(selected.value)
                      setImageCaption(selected.caption)
                      setImageAttribution(selected.attribution)
                    }
                  }}
                  value={
                    coverImageOptions.some((option) => option.value === featuredImageUrl)
                      ? featuredImageUrl
                      : ''
                  }
                >
                  <option value="">Choose an image</option>
                  {coverImageOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="studio-form-field">
                <span>Cover image URL</span>
                <input
                  autoComplete="url"
                  onChange={(event) => setFeaturedImageUrl(event.target.value)}
                  placeholder="https://… or /images/editorial/photos/…"
                  type="text"
                  value={featuredImageUrl}
                />
              </label>
            </div>
          </section>

          <section aria-labelledby="studio-body-title" className="studio-editor-body">
            <h2 className="studio-editor-section-title" id="studio-body-title">The story</h2>
            {fieldErrors.content && (
              <small className="studio-field-error" role="alert">{fieldErrors.content}</small>
            )}
            <ArticleContentEditor blocks={content} onChange={changeContent} />
            <p className="studio-editor-word-count">
              {wordCount} {wordCount === 1 ? 'word' : 'words'} · {readTime} min read
            </p>
          </section>

          <details className="studio-seo-panel">
            <summary>Search and sharing (SEO)</summary>
            <p className="studio-editor-help">
              Optional. Leave these empty to use the title, excerpt and cover image automatically.
            </p>
            <p aria-live="polite" className="studio-seo-preview">
              <strong>{seoTitle.trim() || title.trim() || 'Untitled story'} — The Journal</strong>
              <span>
                {previewHref ||
                  `/articles/${slug.trim() || title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'your-story'}`}
              </span>
              <span>
                {seoDescription.trim() ||
                  subtitle.trim() ||
                  'No description yet. Add an excerpt or a search description.'}
              </span>
            </p>
            <label className="studio-form-field">
              <span>Search title</span>
              <input
                maxLength={255}
                onChange={(event) => setSeoTitle(event.target.value)}
                placeholder={title.trim() || 'Defaults to the article title'}
                value={seoTitle}
              />
            </label>
            <label className="studio-form-field">
              <span>Search description</span>
              <textarea
                maxLength={320}
                onChange={(event) => setSeoDescription(event.target.value)}
                placeholder={subtitle.trim() || 'Defaults to the excerpt'}
                rows={3}
                value={seoDescription}
              />
            </label>
            <label className="studio-form-field">
              <span>Share image URL</span>
              <input
                maxLength={500}
                onChange={(event) => setSeoImageUrl(event.target.value)}
                placeholder="Defaults to the cover image"
                type="text"
                value={seoImageUrl}
              />
            </label>
            <label className="studio-form-field">
              <span>Or upload a share image</span>
              <input
                accept="image/*"
                disabled={uploadingSeoImage}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  setUploadingSeoImage(true)
                  siteSettingsApi
                    .uploadStudioImage(file, 'article-share')
                    .then((result) => setSeoImageUrl(result.url))
                    .catch((caught) =>
                      setSubmitError(
                        caught instanceof ApiError ? caught.message : 'The share image could not be uploaded.',
                      ),
                    )
                    .finally(() => setUploadingSeoImage(false))
                }}
                type="file"
              />
            </label>
            {uploadingSeoImage && <p role="status">Uploading share image…</p>}
            {seoImageUrl && (
              <img alt="Share image preview" className="studio-seo-image-preview" src={seoImageUrl} />
            )}
          </details>

          <button
            aria-controls="studio-more-options"
            aria-expanded={showMore}
            className="studio-editor-more-toggle"
            onClick={() => setShowMore((current) => !current)}
            type="button"
          >
            <ChevronDown
              aria-hidden="true"
              className={showMore ? 'is-open' : ''}
              size={16}
            />
            More options
          </button>

          {showMore && (
            <section
              aria-label="More options"
              className="studio-editor-more-panel"
              id="studio-more-options"
            >
              <label className="studio-form-field">
                <span>{article ? 'Excerpt (subtitle)' : 'Excerpt'}</span>
                <textarea
                  onChange={(event) => setSubtitle(event.target.value)}
                  rows={3}
                  value={subtitle}
                />
                <small>Shown in listings and link previews.</small>
              </label>
              {article && (
                <label className="studio-form-field">
                  <span>Slug</span>
                  <input
                    maxLength={255}
                    onChange={(event) => setSlug(event.target.value)}
                    value={slug}
                  />
                  <small>Changing the slug changes the public article URL.</small>
                </label>
              )}
              <div className="studio-form-field">
                <span>Tags</span>
                {tagsQuery.isLoading ? (
                  <p className="studio-editor-help">Loading tags…</p>
                ) : tagsQuery.isError ? (
                  <p className="studio-field-error">Tags could not be loaded.</p>
                ) : tagsQuery.data?.length ? (
                  <div className="studio-tag-options">
                    {tagsQuery.data.map((tag) => (
                      <label className="studio-inline-checkbox" key={tag.slug}>
                        <input
                          checked={tags.includes(tag.slug)}
                          onChange={(event) => {
                            setTags((current) =>
                              event.target.checked
                                ? [...current, tag.slug]
                                : current.filter((item) => item !== tag.slug),
                            )
                          }}
                          type="checkbox"
                        />
                        {tag.name}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="studio-editor-help">No tags are available yet.</p>
                )}
              </div>
              <label className="studio-inline-checkbox">
                <input
                  checked={isFeatured}
                  onChange={(event) => setIsFeatured(event.target.checked)}
                  type="checkbox"
                />
                Feature this story on the home page
              </label>
              <label className="studio-form-field">
                <span>Image caption</span>
                <input
                  onChange={(event) => setImageCaption(event.target.value)}
                  value={imageCaption}
                />
              </label>
              <label className="studio-form-field">
                <span>Image attribution</span>
                <input
                  onChange={(event) => setImageAttribution(event.target.value)}
                  value={imageAttribution}
                />
              </label>
            </section>
          )}
        </div>

        <aside aria-label="Publish" className="studio-publish-panel">
          <h2>Publish</h2>

          <label className="studio-form-field">
            <span>Status</span>
            <select
              onChange={(event) =>
                setStatus(event.target.value as ArticlePublicationStatus)
              }
              value={status}
            >
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          {status === 'SCHEDULED' && (
            <label className="studio-form-field">
              <span>Schedule date and time</span>
              <input
                aria-invalid={Boolean(fieldErrors.scheduledAt)}
                onChange={(event) => setScheduledAt(fromDateTimeLocal(event.target.value))}
                type="datetime-local"
                value={toDateTimeLocal(scheduledAt)}
              />
              {fieldErrors.scheduledAt && (
                <small className="studio-field-error">{fieldErrors.scheduledAt}</small>
              )}
              <small>The story goes live at this time, in your local time zone.</small>
            </label>
          )}

          <label className="studio-form-field">
            <span>Category <b aria-hidden="true">*</b></span>
            <select
              aria-invalid={Boolean(fieldErrors.category)}
              onChange={(event) => setCategory(event.target.value)}
              required
              value={category}
            >
              <option value="">Choose a category</option>
              {(categoriesQuery.data ?? []).map((item) => (
                <option key={item.slug} value={item.slug}>{item.name}</option>
              ))}
            </select>
            {fieldErrors.category && (
              <small className="studio-field-error">{fieldErrors.category}</small>
            )}
            {categoriesQuery.isLoading && <small>Loading categories…</small>}
            {categoriesQuery.isError && (
              <small className="studio-field-error">Categories could not be loaded.</small>
            )}
          </label>

          <label className="studio-form-field">
            <span>Access</span>
            <select
              onChange={(event) => changeAccessMode(event.target.value as AccessMode)}
              value={accessMode}
            >
              <option value="FREE">Free</option>
              <option value="PAID">Paid</option>
            </select>
          </label>

          {isLegacyPaidRule && (
            <p className="studio-editor-notice">
              This story currently uses the “{accessTypeLabels[accessType]}” rule. Change
              Access to switch it to a one-time purchase.
            </p>
          )}

          {isPurchasable && (
            <>
              <label className="studio-form-field">
                <span>Price (KES) <b aria-hidden="true">*</b></span>
                <input
                  aria-invalid={Boolean(fieldErrors.price)}
                  inputMode="numeric"
                  min="10"
                  onChange={(event) => setPrice(event.target.value)}
                  placeholder="e.g. 150"
                  required
                  step="1"
                  type="number"
                  value={price}
                />
                {fieldErrors.price && (
                  <small className="studio-field-error">{fieldErrors.price}</small>
                )}
                <small>Whole shillings only, minimum KES 10.</small>
              </label>

              <label className="studio-form-field">
                <span>Access period</span>
                <select
                  onChange={(event) => setAccessPeriod(event.target.value as AccessPeriod)}
                  value={accessPeriod}
                >
                  <option value="7">7 days</option>
                  <option value="30">30 days</option>
                  <option value="90">90 days</option>
                  <option value="lifetime">Lifetime</option>
                </select>
                <small>How long a buyer can read the full story after paying.</small>
              </label>
            </>
          )}

          {priceChanged && (
            <p className="studio-editor-notice" role="status">
              Changing the price affects new buyers only. Readers who already paid keep
              the price they paid and their access.
            </p>
          )}

          {paidToFree && (
            <div className="studio-editor-free-confirm">
              <p className="studio-editor-notice">
                Switching to Free lets anyone read this story. Readers who already paid
                keep their access.
              </p>
              <label className="studio-inline-checkbox">
                <input
                  checked={freeConfirm}
                  onChange={(event) => setFreeConfirm(event.target.checked)}
                  type="checkbox"
                />
                Yes, make this story free
              </label>
              {fieldErrors.freeConfirm && (
                <small className="studio-field-error">{fieldErrors.freeConfirm}</small>
              )}
            </div>
          )}

          <button
            className="studio-primary-action studio-publish-button"
            disabled={saving || categoriesQuery.isLoading || categoriesQuery.isError}
            type="submit"
          >
            {saving
              ? <LoaderCircle aria-hidden="true" className="studio-spin" size={16} />
              : status === 'DRAFT'
                ? <Save aria-hidden="true" size={16} />
                : <Send aria-hidden="true" size={16} />}
            {primaryLabel}
          </button>
          <p className="studio-publish-help">
            {article
              ? 'Changes autosave a few seconds after you stop typing.'
              : 'Save a draft first. You can publish or schedule it any time.'}
          </p>
        </aside>
      </form>
    </section>
  )
}

export default StudioArticleFormPage
