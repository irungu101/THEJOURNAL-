import {
  ArrowLeft,
  Eye,
  LoaderCircle,
  Save,
  Send,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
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
import { getJson, ApiError } from '../features/auth/apiClient'
import './StudioArticles.css'

interface MembershipPlan {
  name: string
  slug: string
  price: string
  currency: string
  billing_interval: string
}

interface ArticleFormValues {
  title: string
  slug: string
  subtitle: string
  category: string
  tags: string[]
  featuredImageUrl: string
  imageCaption: string
  imageAttribution: string
  seoTitle: string
  seoDescription: string
  isFeatured: boolean
  status: ArticlePublicationStatus
  accessType: ArticleAccessType
  price: string
  currency: string
  scheduledAt: string | null
  previewBoundary: string
  requiredMembershipPlan: string
}

const accessOptions: Array<{ value: ArticleAccessType; label: string }> = [
  { value: 'FREE', label: 'Free' },
  { value: 'REGISTERED', label: 'Registered readers' },
  { value: 'METERED_PREVIEW', label: 'Metered preview' },
  { value: 'ONE_TIME_PURCHASE', label: 'One-time purchase' },
  { value: 'MEMBERS_ONLY', label: 'Members only' },
  { value: 'MEMBER_OR_PURCHASE', label: 'Members or individual purchase' },
]

const statusOptions: Array<{ value: ArticlePublicationStatus; label: string }> = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'ARCHIVED', label: 'Archived' },
]

const priceAccessTypes: ArticleAccessType[] = [
  'METERED_PREVIEW',
  'ONE_TIME_PURCHASE',
  'MEMBER_OR_PURCHASE',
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

function initialValues(article?: ArticleDetailEntry): ArticleFormValues {
  return {
    title: article?.title ?? '',
    slug: article?.slug ?? '',
    subtitle: article?.subtitle ?? '',
    category: article?.category.slug ?? '',
    tags: article?.tags.map((tag) => tag.slug) ?? [],
    featuredImageUrl: article?.featured_image_url ?? '',
    imageCaption: article?.image_caption ?? '',
    imageAttribution: article?.image_attribution ?? '',
    seoTitle: article?.seo_title ?? '',
    seoDescription: article?.seo_description ?? '',
    isFeatured: article?.is_featured ?? false,
    status: article?.status ?? 'DRAFT',
    accessType: article?.access_type ?? 'FREE',
    price: article?.price ?? '',
    currency: article?.currency ?? 'USD',
    scheduledAt: article?.scheduled_at ?? null,
    previewBoundary: article?.preview_boundary ?? '',
    requiredMembershipPlan: article?.required_membership_plan ?? '',
  }
}

function getBlockLabel(block: ArticleBlock, index: number) {
  let description = ''
  if ('text' in block) description = block.text
  else if (block.type === 'list') description = block.items.join(', ')
  else if (block.type === 'image') description = block.caption
  const excerpt = description.trim().slice(0, 48)
  return `${block.type} ${index + 1}${excerpt ? ` — ${excerpt}` : ''}`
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

  return (
    <ArticleEditor
      article={articleQuery.data}
      key={id ?? 'new'}
    />
  )
}

function ArticleEditor({ article }: { article?: ArticleDetailEntry }) {
  const navigate = useNavigate()
  const createArticle = useCreateArticle()
  const updateArticle = useUpdateArticle()
  const categoriesQuery = useCategories()
  const tagsQuery = useTags()
  const [values, setValues] = useState(() => initialValues(article))
  const [content, setContent] = useState(() =>
    withArticleBlockIds(article?.content ?? []),
  )
  const [submitError, setSubmitError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [isSaving, setIsSaving] = useState(false)
  const submitLock = useRef(false)

  const needsMembershipPlan = values.accessType === 'MEMBERS_ONLY'
    || values.accessType === 'MEMBER_OR_PURCHASE'
  const needsIndividualPrice = priceAccessTypes.includes(values.accessType)
  const plansQuery = useQuery({
    queryKey: ['public-membership-plans'],
    queryFn: () => getJson<MembershipPlan[]>('/memberships/plans/'),
    enabled: needsMembershipPlan,
  })

  const isLockedAccess = values.accessType !== 'FREE'
  const contentOptions = useMemo(
    () => content.map((block, index) => ({
      id: block.id ?? '',
      label: getBlockLabel(block, index),
    })),
    [content],
  )

  function setValue<Key extends keyof ArticleFormValues>(
    key: Key,
    value: ArticleFormValues[Key],
  ) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  function changeContent(nextContent: ArticleBlock[]) {
    const blocks = withArticleBlockIds(nextContent)
    setContent(blocks)
    setValues((current) => {
      if (current.accessType === 'FREE') return current
      const currentBoundaryExists = blocks.some(
        (block) => block.id === current.previewBoundary,
      )
      if (currentBoundaryExists) return current
      return { ...current, previewBoundary: blocks[0]?.id ?? '' }
    })
  }

  function changeAccessType(accessType: ArticleAccessType) {
    setValues((current) => ({
      ...current,
      accessType,
      price: priceAccessTypes.includes(accessType) ? current.price : '',
      previewBoundary: accessType === 'FREE'
        ? ''
        : current.previewBoundary || content[0]?.id || '',
      requiredMembershipPlan:
        accessType === 'MEMBERS_ONLY' || accessType === 'MEMBER_OR_PURCHASE'
          ? current.requiredMembershipPlan
          : '',
    }))
  }

  function getFieldError(...keys: string[]) {
    for (const key of keys) {
      if (fieldErrors[key]) return fieldErrors[key]
    }
    return ''
  }

  async function submit(status: ArticlePublicationStatus) {
    if (submitLock.current) return
    setSubmitError('')
    setFieldErrors({})

    const localErrors: Record<string, string> = {}
    if (!values.title.trim()) localErrors.title = 'Enter an article title.'
    if (!values.category) localErrors.category = 'Choose a category.'
    if (
      priceAccessTypes.includes(values.accessType)
      && (!values.price.trim() || !Number.isFinite(Number(values.price)) || Number(values.price) <= 0)
    ) {
      localErrors.price = 'Enter a positive article price.'
    }
    if (
      status === 'SCHEDULED'
      && (!values.scheduledAt || new Date(values.scheduledAt).getTime() <= Date.now())
    ) {
      localErrors.scheduled_at = 'Choose a future publication date and time.'
    }
    if (
      (status === 'PUBLISHED' || status === 'SCHEDULED')
      && !content.some((block) =>
        block.type === 'image'
        || ('text' in block && Boolean(block.text.trim()))
        || (block.type === 'list' && block.items.some((item) => item.trim())),
      )
    ) {
      localErrors.content = 'Add article content before publishing or scheduling.'
    }
    if (
      isLockedAccess
      && !content.some((block) => block.id === values.previewBoundary)
    ) {
      localErrors.preview_boundary =
        'Choose a content block through which readers may preview the article.'
    }
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors)
      setSubmitError('Review the highlighted fields before saving.')
      return
    }

    submitLock.current = true
    setIsSaving(true)

    const fields = {
      title: values.title.trim(),
      subtitle: values.subtitle,
      content,
      featuredImageUrl: values.featuredImageUrl.trim(),
      imageCaption: values.imageCaption,
      imageAttribution: values.imageAttribution,
      category: values.category,
      tags: values.tags,
      status,
      accessType: values.accessType,
      price: needsIndividualPrice ? values.price.trim() || null : null,
      currency: values.currency.trim().toUpperCase(),
      seoTitle: values.seoTitle,
      seoDescription: values.seoDescription,
      scheduledAt: status === 'SCHEDULED' ? values.scheduledAt : null,
      isFeatured: values.isFeatured,
      previewBoundary: values.accessType === 'FREE' ? '' : values.previewBoundary,
      requiredMembershipPlan: needsMembershipPlan
        ? values.requiredMembershipPlan || null
        : null,
    }

    try {
      if (article) {
        const payload: ArticleUpdatePayload = {
          ...fields,
          slug: values.slug.trim(),
        }
        await updateArticle.mutateAsync({ id: article.id, payload })
      } else {
        const payload: ArticleCreatePayload = fields
        await createArticle.mutateAsync(payload)
      }
      navigate('/studio/articles')
    } catch (error) {
      if (error instanceof ApiError) {
        setFieldErrors(error.fieldErrors)
        setSubmitError(
          Object.keys(error.fieldErrors).length > 0
            ? 'The article could not be saved. Review the field errors below.'
            : error.message,
        )
      } else {
        setSubmitError(
          error instanceof Error
            ? error.message
            : 'The article could not be saved.',
        )
      }
    } finally {
      submitLock.current = false
      setIsSaving(false)
    }
  }

  const saving = isSaving || createArticle.isPending || updateArticle.isPending
  const previewHref = article?.slug
    ? `/articles/${encodeURIComponent(article.slug)}`
    : ''

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-article-form-page">
      <Link className="studio-back-link" to="/studio/articles">
        <ArrowLeft aria-hidden="true" size={15} /> Back to articles
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">{article ? 'Edit article' : 'New story'}</span>
        <h1 id="studio-page-title">{article ? 'Edit article' : 'Create article'}</h1>
        <p>
          Drafts and publication details are saved to the publication’s article
          service. Content remains in its structured editorial format.
        </p>
      </header>

      {article?.status === 'SCHEDULED' && (
        <div className="studio-articles-note">
          This article is marked Scheduled
          {article.scheduled_at
            ? ` for ${new Date(article.scheduled_at).toLocaleString()}.`
            : '.'}
          A scheduled-publication runner must be configured for it to go public
          automatically.
        </div>
      )}

      {submitError && (
        <div className="studio-article-error" role="alert">
          <strong>{submitError}</strong>
          {Object.entries(fieldErrors).map(([field, message]) => (
            <p key={field}>{field.replaceAll('_', ' ')}: {message}</p>
          ))}
        </div>
      )}

      <form
        className="studio-article-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit(article ? values.status : 'DRAFT')
        }}
      >
        <section aria-labelledby="studio-article-writing-title" className="studio-editor-panel">
          <h2 id="studio-article-writing-title">The story</h2>
          <label className="studio-form-field">
            <span>Title <b aria-hidden="true">*</b></span>
            <input
              aria-describedby={getFieldError('title') ? 'studio-title-error' : undefined}
              aria-invalid={Boolean(getFieldError('title'))}
              maxLength={255}
              onChange={(event) => setValue('title', event.target.value)}
              required
              value={values.title}
            />
            {getFieldError('title') && (
              <small className="studio-field-error" id="studio-title-error">
                {getFieldError('title')}
              </small>
            )}
          </label>

          {article && (
            <label className="studio-form-field">
              <span>Slug</span>
              <input
                maxLength={255}
                onChange={(event) => setValue('slug', event.target.value)}
                value={values.slug}
              />
              <small>Changing the slug changes the public article URL.</small>
            </label>
          )}

          <label className="studio-form-field">
            <span>Excerpt</span>
            <textarea
              onChange={(event) => setValue('subtitle', event.target.value)}
              rows={3}
              value={values.subtitle}
            />
            <small>This is the article subtitle used in public listings.</small>
          </label>

          <div className="studio-form-field">
            <span>Article content <b aria-hidden="true">*</b></span>
            {getFieldError('content') && (
              <small className="studio-field-error" role="alert">
                {getFieldError('content')}
              </small>
            )}
            <ArticleContentEditor blocks={content} onChange={changeContent} />
          </div>
        </section>

        <aside className="studio-editor-sidebar">
          <section aria-labelledby="studio-article-publish-title" className="studio-editor-panel">
            <h2 id="studio-article-publish-title">Publication</h2>
            {article ? (
              <label className="studio-form-field">
                <span>Status</span>
                <select
                  onChange={(event) =>
                    setValue('status', event.target.value as ArticlePublicationStatus)
                  }
                  value={values.status}
                >
                  {statusOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="studio-editor-help">
                New articles are drafts until you publish or schedule them.
              </p>
            )}
            <label className="studio-form-field">
              <span>Scheduled publication time</span>
              <input
                aria-invalid={Boolean(getFieldError('scheduled_at'))}
                onChange={(event) =>
                  setValue(
                    'scheduledAt',
                    event.target.value
                      ? new Date(event.target.value).toISOString()
                      : null,
                  )
                }
                type="datetime-local"
                value={toDateTimeLocal(values.scheduledAt)}
              />
              {getFieldError('scheduled_at') && (
                <small className="studio-field-error">
                  {getFieldError('scheduled_at')}
                </small>
              )}
              <small>Scheduling requires a future time. The server must run the scheduled-publication command for articles to publish automatically.</small>
            </label>
            <label className="studio-form-field">
              <span>Category <b aria-hidden="true">*</b></span>
              <select
                aria-invalid={Boolean(getFieldError('category'))}
                onChange={(event) => setValue('category', event.target.value)}
                required
                value={values.category}
              >
                <option value="">Choose a category</option>
                {(categoriesQuery.data ?? []).map((item) => (
                  <option key={item.slug} value={item.slug}>{item.name}</option>
                ))}
              </select>
              {getFieldError('category') && (
                <small className="studio-field-error">{getFieldError('category')}</small>
              )}
              {categoriesQuery.isLoading && <small>Loading categories…</small>}
              {categoriesQuery.isError && (
                <small className="studio-field-error">Categories could not be loaded.</small>
              )}
            </label>
            <label className="studio-inline-checkbox">
              <input
                checked={values.isFeatured}
                onChange={(event) => setValue('isFeatured', event.target.checked)}
                type="checkbox"
              />
              Feature this article
            </label>
          </section>

          <section aria-labelledby="studio-article-access-title" className="studio-editor-panel">
            <h2 id="studio-article-access-title">Reader access</h2>
            <label className="studio-form-field">
              <span>Access type</span>
              <select
                onChange={(event) =>
                  changeAccessType(event.target.value as ArticleAccessType)
                }
                value={values.accessType}
              >
                {accessOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            {isLockedAccess && (
              <>
                <label className="studio-form-field">
                  <span>Preview ends after <b aria-hidden="true">*</b></span>
                  <select
                    aria-invalid={Boolean(getFieldError('preview_boundary'))}
                    onChange={(event) => setValue('previewBoundary', event.target.value)}
                    required
                    value={values.previewBoundary}
                  >
                    <option value="">Choose a content block</option>
                    {contentOptions.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                  {getFieldError('preview_boundary') && (
                    <small className="studio-field-error">
                      {getFieldError('preview_boundary')}
                    </small>
                  )}
                  <small>Readers can see the selected block and earlier content.</small>
                </label>
              </>
            )}
            {needsMembershipPlan && (
              <label className="studio-form-field">
                <span>Required membership plan</span>
                <select
                  onChange={(event) =>
                    setValue('requiredMembershipPlan', event.target.value)
                  }
                  value={values.requiredMembershipPlan}
                >
                  <option value="">Any active plan (optional)</option>
                  {(plansQuery.data ?? []).map((plan) => (
                    <option key={plan.slug} value={plan.slug}>
                      {plan.name} · {plan.price} {plan.currency} / {plan.billing_interval.toLowerCase()}
                    </option>
                  ))}
                </select>
                {plansQuery.isLoading && <small>Loading active plans…</small>}
                {plansQuery.isError && (
                  <small className="studio-field-error">
                    Active plans could not be loaded. A plan selection is optional.
                  </small>
                )}
              </label>
            )}
            {needsIndividualPrice && (
              <>
                <label className="studio-form-field">
                  <span>Individual article price <b aria-hidden="true">*</b></span>
                  <input
                    aria-invalid={Boolean(getFieldError('price'))}
                    min="0.01"
                    onChange={(event) => setValue('price', event.target.value)}
                    required
                    step="0.01"
                    type="number"
                    value={values.price}
                  />
                  {getFieldError('price') && (
                    <small className="studio-field-error">{getFieldError('price')}</small>
                  )}
                  <small>Price is validated against the payment provider’s supported currencies and minimums.</small>
                </label>
                <label className="studio-form-field">
                  <span>Currency</span>
                  <select
                    onChange={(event) => setValue('currency', event.target.value)}
                    value={values.currency}
                  >
                    {['USD', 'NGN', 'GHS', 'ZAR', 'KES', 'XOF'].map((currency) => (
                      <option key={currency} value={currency}>{currency}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {needsIndividualPrice && (
              <p className="studio-editor-notice">
                The configured price will be shown to readers. Individual article checkout is not available yet.
              </p>
            )}
          </section>

          <section aria-labelledby="studio-article-image-title" className="studio-editor-panel">
            <h2 id="studio-article-image-title">Cover image</h2>
            <label className="studio-form-field">
              <span>Choose an image from the editorial library</span>
              <select
                onChange={(event) => {
                  const selected = coverImageOptions.find(
                    (option) => option.value === event.target.value,
                  )
                  if (selected) {
                    setValues((current) => ({
                      ...current,
                      featuredImageUrl: selected.value,
                      imageCaption: selected.caption,
                      imageAttribution: selected.attribution,
                    }))
                  }
                }}
                value={coverImageOptions.some((option) => option.value === values.featuredImageUrl)
                  ? values.featuredImageUrl
                  : ''}
              >
                <option value="">Choose an image</option>
                {coverImageOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="studio-form-field">
              <span>Image URL or site image path</span>
              <input
                autoComplete="url"
                onChange={(event) => setValue('featuredImageUrl', event.target.value)}
                placeholder="https://… or /images/editorial/photos/…"
                type="text"
                value={values.featuredImageUrl}
              />
              <small>Upload storage is not configured; choose a supplied image or paste a hosted image URL.</small>
            </label>
            <label className="studio-form-field">
              <span>Image caption</span>
              <input
                onChange={(event) => setValue('imageCaption', event.target.value)}
                value={values.imageCaption}
              />
            </label>
            <label className="studio-form-field">
              <span>Image attribution</span>
              <input
                onChange={(event) => setValue('imageAttribution', event.target.value)}
                value={values.imageAttribution}
              />
            </label>
          </section>

          <section aria-labelledby="studio-article-tags-title" className="studio-editor-panel">
            <h2 id="studio-article-tags-title">Tags</h2>
            {tagsQuery.isLoading ? (
              <p className="studio-editor-help">Loading existing tags…</p>
            ) : tagsQuery.isError ? (
              <p className="studio-field-error">Tags could not be loaded.</p>
            ) : tagsQuery.data?.length ? (
              <div className="studio-tag-options">
                {tagsQuery.data.map((tag) => (
                  <label className="studio-inline-checkbox" key={tag.slug}>
                    <input
                      checked={values.tags.includes(tag.slug)}
                      onChange={(event) => {
                        const nextTags = event.target.checked
                          ? [...values.tags, tag.slug]
                          : values.tags.filter((slug) => slug !== tag.slug)
                        setValue('tags', nextTags)
                      }}
                      type="checkbox"
                    />
                    {tag.name}
                  </label>
                ))}
              </div>
            ) : (
              <p className="studio-editor-help">
                No existing tags are available. Tag creation is not supported by the article API.
              </p>
            )}
          </section>

          <section aria-labelledby="studio-article-seo-title" className="studio-editor-panel">
            <h2 id="studio-article-seo-title">Search appearance</h2>
            <label className="studio-form-field">
              <span>SEO title</span>
              <input
                maxLength={255}
                onChange={(event) => setValue('seoTitle', event.target.value)}
                value={values.seoTitle}
              />
            </label>
            <label className="studio-form-field">
              <span>SEO description</span>
              <textarea
                onChange={(event) => setValue('seoDescription', event.target.value)}
                rows={3}
                value={values.seoDescription}
              />
            </label>
          </section>
        </aside>

        <div className="studio-article-form-actions">
          {article && previewHref && (
            <a
              className="studio-secondary-action"
              href={previewHref}
              rel="noreferrer"
              target="_blank"
            >
              <Eye aria-hidden="true" size={16} /> Preview
            </a>
          )}
          <div>
            <button
              className="studio-secondary-action"
              disabled={saving || categoriesQuery.isLoading || categoriesQuery.isError}
              onClick={() => void submit('SCHEDULED')}
              type="button"
            >
              Schedule article
            </button>
            <button
              className="studio-secondary-action"
              disabled={saving || categoriesQuery.isLoading || categoriesQuery.isError}
              type="submit"
            >
              {saving
                ? <LoaderCircle aria-hidden="true" className="studio-spin" size={16} />
                : <Save aria-hidden="true" size={16} />}
              {article ? 'Save changes' : 'Save draft'}
            </button>
            <button
              className="studio-primary-action"
              disabled={saving || categoriesQuery.isLoading || categoriesQuery.isError}
              onClick={() => void submit('PUBLISHED')}
              type="button"
            >
              {saving
                ? <LoaderCircle aria-hidden="true" className="studio-spin" size={16} />
                : <Send aria-hidden="true" size={16} />}
              {article?.status === 'PUBLISHED' ? 'Publish updates' : 'Publish'}
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}

export default StudioArticleFormPage
