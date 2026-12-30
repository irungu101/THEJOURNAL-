import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  Switch,
  Textarea,
} from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { useCategories, useCreatorArticles } from '../features/articles/articleQueries'
import { ApiError } from '../features/auth/apiClient'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import type { StudioSiteSettings } from '../features/site/siteSettingsApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioHomepage.css'
import './StudioMemberships.css'

interface WorkItem {
  title: string
  description: string
  url: string
  image_url: string
  active: boolean
}

const EMPTY_WORK: WorkItem = {
  title: '',
  description: '',
  url: '',
  image_url: '',
  active: true,
}

function StudioHomepagePage() {
  usePageMeta('Homepage — Studio — The Journal', 'Choose the featured article, intro text, categories and selected work on the homepage.')
  const [settings, setSettings] = useState<StudioSiteSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [headline, setHeadline] = useState('')
  const [paragraph, setParagraph] = useState('')
  const [featuredSlug, setFeaturedSlug] = useState('')
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [work, setWork] = useState<WorkItem[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null)

  const categoriesQuery = useCategories()
  const articlesQuery = useCreatorArticles({ page: 1, pageSize: 100, ordering: '-updated_at' })
  const publishedArticles = useMemo(
    () => (articlesQuery.data?.results ?? []).filter((article) => article.status === 'PUBLISHED'),
    [articlesQuery.data],
  )

  useEffect(() => {
    let active = true
    siteSettingsApi
      .getStudio()
      .then((value) => {
        if (!active) return
        setSettings(value)
        setHeadline(value.homepage_headline ?? '')
        setParagraph(value.homepage_paragraph ?? '')
        setFeaturedSlug(value.homepage_featured_slug ?? '')
        setSelectedCategories(Array.isArray(value.homepage_categories) ? value.homepage_categories : [])
        const items = Array.isArray(value.selected_work) ? value.selected_work : []
        setWork(
          [...items]
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((item) => ({
              title: item.title ?? '',
              description: item.description ?? '',
              url: item.url ?? '',
              image_url: item.image_url ?? '',
              active: item.active !== false,
            })),
        )
      })
      .catch((caught) => {
        if (active) {
          setLoadError(caught instanceof ApiError ? caught.message : 'Homepage settings could not be loaded.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  function updateWork(index: number, patch: Partial<WorkItem>) {
    setNotice('')
    setWork((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }

  function moveWork(index: number, direction: -1 | 1) {
    setWork((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  async function handleImageUpload(index: number, file: File | undefined) {
    if (!file) return
    setError('')
    setUploadingIndex(index)
    try {
      const result = await siteSettingsApi.uploadStudioImage(file, 'selected-work')
      updateWork(index, { image_url: result.url })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The image could not be uploaded.')
    } finally {
      setUploadingIndex(null)
    }
  }

  function validate() {
    if (headline.trim().length > 200) return 'Keep the intro headline under 200 characters.'
    if (work.length > 6) return 'Choose up to 6 selected work items.'
    for (const [index, item] of work.entries()) {
      if (!item.title.trim()) return `Selected work item ${index + 1} needs a title.`
      const url = item.url.trim()
      if (!url || !(url.startsWith('/') || url.startsWith('https://') || url.startsWith('http://'))) {
        return `Selected work item ${index + 1} needs a site link or a full https:// link.`
      }
      const imageUrl = item.image_url.trim()
      if (
        imageUrl &&
        !(imageUrl.startsWith('/') || imageUrl.startsWith('https://') || imageUrl.startsWith('http://'))
      ) {
        return `Selected work item ${index + 1} has an invalid image link.`
      }
    }
    return ''
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const validation = validate()
    if (validation) {
      setError(validation)
      return
    }
    setSaving(true)
    try {
      const updated = await siteSettingsApi.updateStudio({
        homepage_headline: headline.trim(),
        homepage_paragraph: paragraph.trim(),
        homepage_featured_slug: featuredSlug,
        homepage_categories: selectedCategories,
        selected_work: work.map((item, index) => ({
          title: item.title.trim(),
          description: item.description.trim(),
          url: item.url.trim(),
          image_url: item.image_url.trim(),
          order: index,
          active: item.active,
        })),
      })
      setSettings(updated)
      setNotice('Homepage saved. Visitors see these changes on the homepage.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The homepage could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  function toggleCategory(slug: string, checked: boolean) {
    setNotice('')
    setSelectedCategories((current) =>
      checked ? [...new Set([...current, slug])] : current.filter((item) => item !== slug),
    )
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-homepage-page">
      <header className="studio-page-heading">
        <div>
          <span className="studio-eyebrow">Site</span>
          <h1 id="studio-page-title">Homepage</h1>
          <p>Choose the intro words, the featured story, the categories and the selected work.</p>
        </div>
        <a className="studio-secondary-action" href="/" rel="noreferrer" target="_blank">
          <ExternalLink aria-hidden="true" size={15} /> View homepage
        </a>
      </header>

      <StudioSuccessNotice
        notice={
          notice
            ? { message: notice, actions: [{ label: 'View homepage', to: '/' }] }
            : null
        }
        onDismiss={() => setNotice('')}
      />

      {loading && <p role="status">Loading homepage settings…</p>}
      {loadError && (
        <p className="studio-form-error" role="alert">
          {loadError}
        </p>
      )}
      {error && (
        <p className="studio-form-error" role="alert">
          {error}
        </p>
      )}

      {settings && (
        <form className="studio-form-stack" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <FormSection
            description="Shown beside the cutout photo at the top of the homepage. Leave empty to use the default words."
            title="Intro"
          >
            <FormField hint="Up to 200 characters." label="Intro headline">
              <Input
                maxLength={200}
                onChange={(event) => {
                  setNotice('')
                  setHeadline(event.target.value)
                }}
                type="text"
                value={headline}
              />
            </FormField>
            <FormField label="Intro paragraph">
              <Textarea
                maxLength={600}
                onChange={(event) => {
                  setNotice('')
                  setParagraph(event.target.value)
                }}
                rows={3}
                value={paragraph}
              />
            </FormField>
          </FormSection>

          <FormSection
            description="Pick one published story for the featured spot, or let the newest story be featured."
            title="Featured article"
          >
            <FormField label="Featured story">
              <select
                className="studio-select"
                onChange={(event) => {
                  setNotice('')
                  setFeaturedSlug(event.target.value)
                }}
                value={featuredSlug}
              >
                <option value="">Latest entry (automatic)</option>
                {publishedArticles.map((article) => (
                  <option key={article.id} value={article.slug}>
                    {article.title}
                  </option>
                ))}
              </select>
            </FormField>
            {publishedArticles.length === 0 && !articlesQuery.isLoading && (
              <p className="studio-form-hint">No published stories yet. The newest story is used when one is published.</p>
            )}
          </FormSection>

          <FormSection
            description="Tick the categories to show on the homepage. Leave all unticked to show every category that has stories."
            title="Categories to show"
          >
            {(categoriesQuery.data ?? []).length === 0 ? (
              <p className="studio-form-hint">No categories yet.</p>
            ) : (
              <div className="studio-homepage-checkboxes">
                {(categoriesQuery.data ?? []).map((category) => (
                  <label className="studio-inline-checkbox" key={category.slug}>
                    <input
                      checked={selectedCategories.includes(category.slug)}
                      onChange={(event) => toggleCategory(category.slug, event.target.checked)}
                      type="checkbox"
                    />
                    {category.name}
                  </label>
                ))}
              </div>
            )}
          </FormSection>

          <FormSection
            description="Up to 6 items. Use the arrows to set the order. Only active items appear on the homepage."
            title="Selected work"
          >
            {work.length === 0 && (
              <p className="studio-form-hint">No selected work items yet. Add up to 6.</p>
            )}
            <div className="studio-selected-work-list">
              {work.map((item, index) => (
                <div className="studio-selected-work-item" key={index}>
                  <div className="studio-selected-work-head">
                    <strong>Item {index + 1}</strong>
                    <div className="studio-selected-work-tools">
                      <button
                        aria-label={`Move item ${index + 1} up`}
                        className="studio-icon-button"
                        disabled={index === 0}
                        onClick={() => moveWork(index, -1)}
                        type="button"
                      >
                        <ArrowUp aria-hidden="true" size={16} />
                      </button>
                      <button
                        aria-label={`Move item ${index + 1} down`}
                        className="studio-icon-button"
                        disabled={index === work.length - 1}
                        onClick={() => moveWork(index, 1)}
                        type="button"
                      >
                        <ArrowDown aria-hidden="true" size={16} />
                      </button>
                      <button
                        aria-label={`Remove item ${index + 1}`}
                        className="studio-icon-button"
                        onClick={() => {
                          setNotice('')
                          setWork((current) => current.filter((_, i) => i !== index))
                        }}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="studio-form-grid">
                    <FormField label="Title" required>
                      <Input
                        maxLength={120}
                        onChange={(event) => updateWork(index, { title: event.target.value })}
                        type="text"
                        value={item.title}
                      />
                    </FormField>
                    <FormField label="Link" required>
                      <Input
                        maxLength={500}
                        onChange={(event) => updateWork(index, { url: event.target.value })}
                        placeholder="/articles/… or https://…"
                        type="text"
                        value={item.url}
                      />
                    </FormField>
                    <FormField label="Short description" wide>
                      <Textarea
                        maxLength={300}
                        onChange={(event) => updateWork(index, { description: event.target.value })}
                        rows={2}
                        value={item.description}
                      />
                    </FormField>
                    <FormField hint="Upload an image or paste a link." label="Image (optional)">
                      <Input
                        accept="image/*"
                        disabled={uploadingIndex === index}
                        onChange={(event) => void handleImageUpload(index, event.target.files?.[0])}
                        type="file"
                      />
                    </FormField>
                    <FormField label="Image URL (optional)">
                      <Input
                        maxLength={500}
                        onChange={(event) => updateWork(index, { image_url: event.target.value })}
                        placeholder="https://…"
                        type="text"
                        value={item.image_url}
                      />
                    </FormField>
                  </div>
                  {uploadingIndex === index && <p role="status">Uploading image…</p>}
                  {item.image_url && (
                    <img alt="" className="studio-selected-work-image" src={item.image_url} />
                  )}
                  <Switch
                    checked={item.active}
                    description="Show this item on the homepage."
                    label="Active"
                    onChange={(checked) => updateWork(index, { active: checked })}
                  />
                </div>
              ))}
            </div>
            <Button
              disabled={work.length >= 6}
              onClick={() => {
                setNotice('')
                setWork((current) => [...current, { ...EMPTY_WORK }])
              }}
              type="button"
              variant="secondary"
            >
              <Plus aria-hidden="true" size={15} /> Add work item
            </Button>
            {work.length >= 6 && <p className="studio-form-hint">You have reached the limit of 6 items.</p>}
          </FormSection>

          <ActionBar>
            <Button loading={saving} type="submit">
              {saving ? 'Saving…' : 'Save homepage'}
            </Button>
            <Link className="studio-secondary-action" to="/studio/settings">
              Site settings
            </Link>
          </ActionBar>
        </form>
      )}
    </section>
  )
}

export default StudioHomepagePage
