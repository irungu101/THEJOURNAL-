import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Button,
  FormField,
  FormSection,
  Input,
} from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { ApiError } from '../features/auth/apiClient'
import { organiseApi } from '../features/studio/organiseApi'
import type { OrganiseCategory, OrganiseTag } from '../features/studio/organiseApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioOrganise.css'
import './StudioMemberships.css'

function StudioOrganisePage() {
  usePageMeta('Organise — Studio — The Journal', 'Manage categories and tags for your stories.')
  const [categories, setCategories] = useState<OrganiseCategory[]>([])
  const [tags, setTags] = useState<OrganiseTag[]>([])
  const [catDrafts, setCatDrafts] = useState<Record<number, { name: string; order: string }>>({})
  const [tagDrafts, setTagDrafts] = useState<Record<number, string>>({})
  const [moveTargets, setMoveTargets] = useState<Record<number, string>>({})
  const [mergeTargets, setMergeTargets] = useState<Record<number, string>>({})
  const [newCategory, setNewCategory] = useState('')
  const [newCategoryOrder, setNewCategoryOrder] = useState('0')
  const [newTag, setNewTag] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [categoryData, tagData] = await Promise.all([
        organiseApi.listCategories(),
        organiseApi.listTags(),
      ])
      setCategories(categoryData.results)
      setTags(tagData.results)
      setCatDrafts(
        Object.fromEntries(
          categoryData.results.map((category) => [
            category.id,
            { name: category.name, order: String(category.display_order) },
          ]),
        ),
      )
      setTagDrafts(Object.fromEntries(tagData.results.map((tag) => [tag.id, tag.name])))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Categories and tags could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function showError(caught: unknown, fallback: string) {
    setNotice('')
    setError(caught instanceof ApiError ? caught.message : fallback)
  }

  async function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newCategory.trim()
    if (!name) {
      setError('Enter a category name.')
      return
    }
    setBusy('category-new')
    setError('')
    setNotice('')
    try {
      await organiseApi.createCategory({ name, display_order: Number(newCategoryOrder) || 0 })
      setNewCategory('')
      setNewCategoryOrder('0')
      setNotice(`Category “${name}” added.`)
      await load()
    } catch (caught) {
      showError(caught, 'The category could not be added.')
    } finally {
      setBusy('')
    }
  }

  async function saveCategory(category: OrganiseCategory) {
    const draft = catDrafts[category.id]
    if (!draft || !draft.name.trim()) {
      setError('Enter a category name.')
      return
    }
    setBusy(`category-${category.id}`)
    setError('')
    setNotice('')
    try {
      await organiseApi.updateCategory(category.id, {
        name: draft.name.trim(),
        display_order: Number(draft.order) || 0,
      })
      setNotice(`Category “${draft.name.trim()}” saved.`)
      await load()
    } catch (caught) {
      showError(caught, 'The category could not be saved.')
    } finally {
      setBusy('')
    }
  }

  async function deleteCategory(category: OrganiseCategory) {
    const target = moveTargets[category.id]
    if (category.article_count > 0 && !target) {
      setError('Choose where to move these articles before deleting this category.')
      return
    }
    if (
      !window.confirm(
        category.article_count > 0
          ? `Delete “${category.name}” and move ${category.article_count} article(s) to the chosen category?`
          : `Delete “${category.name}”?`,
      )
    ) {
      return
    }
    setBusy(`category-${category.id}`)
    setError('')
    setNotice('')
    try {
      await organiseApi.deleteCategory(category.id, target ? Number(target) : undefined)
      setNotice(`Category “${category.name}” deleted.`)
      await load()
    } catch (caught) {
      showError(caught, 'The category could not be deleted.')
    } finally {
      setBusy('')
    }
  }

  async function addTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newTag.trim()
    if (!name) {
      setError('Enter a tag name.')
      return
    }
    setBusy('tag-new')
    setError('')
    setNotice('')
    try {
      await organiseApi.createTag({ name })
      setNewTag('')
      setNotice(`Tag “${name}” added.`)
      await load()
    } catch (caught) {
      showError(caught, 'The tag could not be added.')
    } finally {
      setBusy('')
    }
  }

  async function renameTag(tag: OrganiseTag) {
    const name = (tagDrafts[tag.id] ?? '').trim()
    if (!name) {
      setError('Enter a tag name.')
      return
    }
    setBusy(`tag-${tag.id}`)
    setError('')
    setNotice('')
    try {
      await organiseApi.updateTag(tag.id, { name })
      setNotice(`Tag “${name}” saved.`)
      await load()
    } catch (caught) {
      showError(caught, 'The tag could not be saved.')
    } finally {
      setBusy('')
    }
  }

  async function mergeTag(tag: OrganiseTag) {
    const target = mergeTargets[tag.id]
    if (!target) {
      setError('Choose the tag to merge into.')
      return
    }
    const targetTag = tags.find((item) => String(item.id) === target)
    if (
      !window.confirm(
        `Merge “${tag.name}” into “${targetTag?.name ?? target}”? Stories keep the target tag.`,
      )
    ) {
      return
    }
    setBusy(`tag-${tag.id}`)
    setError('')
    setNotice('')
    try {
      const result = await organiseApi.mergeTag(tag.id, Number(target))
      setNotice(
        `“${tag.name}” merged into “${targetTag?.name ?? target}”. ${result.moved_articles} article(s) updated.`,
      )
      await load()
    } catch (caught) {
      showError(caught, 'The tags could not be merged.')
    } finally {
      setBusy('')
    }
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-organise-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Writing</span>
        <h1 id="studio-page-title">Organise</h1>
        <p>Create, rename and reorder categories. Rename tags or merge one tag into another.</p>
      </header>

      <StudioSuccessNotice notice={notice ? { message: notice } : null} onDismiss={() => setNotice('')} />
      {error && (
        <p className="studio-form-error" role="alert">
          {error}
        </p>
      )}
      {loading && <p role="status">Loading categories and tags…</p>}

      {!loading && (
        <>
          <FormSection
            description="Categories group stories in the public lists. Deleting a category with stories needs a new home for them."
            title="Categories"
          >
            <form className="studio-organise-add" noValidate onSubmit={(event) => void addCategory(event)}>
              <FormField label="New category name">
                <Input
                  maxLength={100}
                  onChange={(event) => setNewCategory(event.target.value)}
                  placeholder="e.g. Travel"
                  type="text"
                  value={newCategory}
                />
              </FormField>
              <FormField label="Order">
                <Input
                  inputMode="numeric"
                  min="0"
                  onChange={(event) => setNewCategoryOrder(event.target.value)}
                  type="number"
                  value={newCategoryOrder}
                />
              </FormField>
              <Button loading={busy === 'category-new'} type="submit" variant="secondary">
                <Plus aria-hidden="true" size={15} /> Add category
              </Button>
            </form>

            {categories.length === 0 ? (
              <p className="studio-form-hint">No categories yet. Add one above.</p>
            ) : (
              <div className="studio-organise-list">
                {categories.map((category) => {
                  const draft = catDrafts[category.id] ?? { name: category.name, order: String(category.display_order) }
                  const others = categories.filter((item) => item.id !== category.id)
                  const isBusy = busy === `category-${category.id}`
                  return (
                    <div className="studio-organise-row" key={category.id}>
                      <div className="studio-organise-fields">
                        <FormField label={`Category name (${category.article_count} article${category.article_count === 1 ? '' : 's'})`}>
                          <Input
                            maxLength={100}
                            onChange={(event) =>
                              setCatDrafts((current) => ({
                                ...current,
                                [category.id]: { ...draft, name: event.target.value },
                              }))
                            }
                            type="text"
                            value={draft.name}
                          />
                        </FormField>
                        <FormField label="Order">
                          <Input
                            inputMode="numeric"
                            min="0"
                            onChange={(event) =>
                              setCatDrafts((current) => ({
                                ...current,
                                [category.id]: { ...draft, order: event.target.value },
                              }))
                            }
                            type="number"
                            value={draft.order}
                          />
                        </FormField>
                        {category.article_count > 0 && (
                          <FormField label="Move articles to">
                            <select
                              className="studio-select"
                              onChange={(event) =>
                                setMoveTargets((current) => ({
                                  ...current,
                                  [category.id]: event.target.value,
                                }))
                              }
                              value={moveTargets[category.id] ?? ''}
                            >
                              <option value="">Choose a category</option>
                              {others.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                            </select>
                          </FormField>
                        )}
                      </div>
                      <div className="studio-organise-actions">
                        <Button
                          loading={isBusy}
                          onClick={() => void saveCategory(category)}
                          type="button"
                          variant="secondary"
                        >
                          Save
                        </Button>
                        <Button
                          disabled={isBusy || (category.article_count > 0 && others.length === 0)}
                          onClick={() => void deleteCategory(category)}
                          type="button"
                          variant="secondary"
                        >
                          <Trash2 aria-hidden="true" size={15} /> Delete
                        </Button>
                      </div>
                      {category.article_count > 0 && others.length === 0 && (
                        <p className="studio-form-hint">Add another category before deleting this one.</p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </FormSection>

          <FormSection
            description="Tags describe stories in more detail. Merge a tag into another to keep every story tagged once."
            title="Tags"
          >
            <form className="studio-organise-add" noValidate onSubmit={(event) => void addTag(event)}>
              <FormField label="New tag name">
                <Input
                  maxLength={50}
                  onChange={(event) => setNewTag(event.target.value)}
                  placeholder="e.g. Essays"
                  type="text"
                  value={newTag}
                />
              </FormField>
              <Button loading={busy === 'tag-new'} type="submit" variant="secondary">
                <Plus aria-hidden="true" size={15} /> Add tag
              </Button>
            </form>

            {tags.length === 0 ? (
              <p className="studio-form-hint">No tags yet. Add one above.</p>
            ) : (
              <div className="studio-organise-list">
                {tags.map((tag) => {
                  const isBusy = busy === `tag-${tag.id}`
                  const others = tags.filter((item) => item.id !== tag.id)
                  return (
                    <div className="studio-organise-row" key={tag.id}>
                      <div className="studio-organise-fields">
                        <FormField label={`Tag name (${tag.article_count} article${tag.article_count === 1 ? '' : 's'})`}>
                          <Input
                            maxLength={50}
                            onChange={(event) =>
                              setTagDrafts((current) => ({ ...current, [tag.id]: event.target.value }))
                            }
                            type="text"
                            value={tagDrafts[tag.id] ?? tag.name}
                          />
                        </FormField>
                        {others.length > 0 && (
                          <FormField label="Merge into">
                            <select
                              className="studio-select"
                              onChange={(event) =>
                                setMergeTargets((current) => ({
                                  ...current,
                                  [tag.id]: event.target.value,
                                }))
                              }
                              value={mergeTargets[tag.id] ?? ''}
                            >
                              <option value="">Choose a tag</option>
                              {others.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                            </select>
                          </FormField>
                        )}
                      </div>
                      <div className="studio-organise-actions">
                        <Button
                          loading={isBusy}
                          onClick={() => void renameTag(tag)}
                          type="button"
                          variant="secondary"
                        >
                          Save
                        </Button>
                        {others.length > 0 && (
                          <Button
                            disabled={isBusy}
                            onClick={() => void mergeTag(tag)}
                            type="button"
                            variant="secondary"
                          >
                            Merge
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </FormSection>
        </>
      )}

      <Link className="studio-secondary-action" to="/studio/articles">
        Back to articles
      </Link>
    </section>
  )
}

export default StudioOrganisePage
