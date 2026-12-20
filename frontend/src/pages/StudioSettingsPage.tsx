import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import type { StudioSiteSettings } from '../features/site/siteSettingsApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioMemberships.css'

function toLocalInput(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const offset = date.getTimezoneOffset()
  const local = new Date(date.getTime() - offset * 60 * 1000)
  return local.toISOString().slice(0, 16)
}

function toUtcIso(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function StudioSettingsPage() {
  usePageMeta('Studio settings — The Journal', 'Site settings, feature switches and announcement banner.')
  const [settings, setSettings] = useState<StudioSiteSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    siteSettingsApi
      .getStudio()
      .then((value) => {
        if (active) setSettings(value)
      })
      .catch((caught) => {
        if (active) {
          setError(caught instanceof ApiError ? caught.message : 'Settings could not be loaded.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  function update<K extends keyof StudioSiteSettings>(key: K, value: StudioSiteSettings[K]) {
    setSavedMessage('')
    setSettings((current) => (current ? { ...current, [key]: value } : current))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings) return
    setError('')
    setSavedMessage('')
    setSaving(true)
    try {
      const updated = await siteSettingsApi.updateStudio({
        site_name: settings.site_name,
        tagline: settings.tagline,
        events_enabled: settings.events_enabled,
        shop_enabled: settings.shop_enabled,
        announcement_text: settings.announcement_text,
        announcement_link: settings.announcement_link,
        announcement_enabled: settings.announcement_enabled,
        announcement_end_at: settings.announcement_end_at,
      })
      setSettings(updated)
      setSavedMessage('Settings saved.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Settings could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="studio-section-page studio-settings-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Site controls</span>
        <h1>Settings</h1>
        <p>Switch parts of the public site on or off, and edit the shared name and announcement.</p>
      </header>

      {loading && <p role="status">Loading settings…</p>}
      {error && <p className="studio-form-error" role="alert">{error}</p>}

      {settings && (
        <form className="studio-settings-form" onSubmit={(event) => void handleSubmit(event)}>
          <fieldset>
            <legend>Site identity</legend>
            <label>
              Site name
              <input
                maxLength={120}
                onChange={(event) => update('site_name', event.target.value)}
                required
                type="text"
                value={settings.site_name}
              />
            </label>
            <label>
              Tagline
              <input
                maxLength={200}
                onChange={(event) => update('tagline', event.target.value)}
                type="text"
                value={settings.tagline}
              />
            </label>
          </fieldset>

          <fieldset>
            <legend>Feature switches</legend>
            <label className="studio-toggle-row">
              <input
                checked={settings.events_enabled}
                onChange={(event) => update('events_enabled', event.target.checked)}
                type="checkbox"
              />
              <span>
                <strong>Events</strong>
                <small>When off, events are hidden and new ticket sales stop. Existing tickets still open.</small>
              </span>
            </label>
            <label className="studio-toggle-row">
              <input
                checked={settings.shop_enabled}
                onChange={(event) => update('shop_enabled', event.target.checked)}
                type="checkbox"
              />
              <span>
                <strong>Shop</strong>
                <small>When off, the shop is hidden and new checkout stops. Existing orders stay viewable.</small>
              </span>
            </label>
          </fieldset>

          <fieldset>
            <legend>Announcement banner</legend>
            <label className="studio-toggle-row">
              <input
                checked={settings.announcement_enabled}
                onChange={(event) => update('announcement_enabled', event.target.checked)}
                type="checkbox"
              />
              <span>
                <strong>Show banner</strong>
                <small>Visitors can dismiss the banner; it stays hidden for them.</small>
              </span>
            </label>
            <label>
              Banner text
              <input
                maxLength={300}
                onChange={(event) => update('announcement_text', event.target.value)}
                type="text"
                value={settings.announcement_text}
              />
            </label>
            <label>
              Banner link (optional)
              <input
                maxLength={500}
                onChange={(event) => update('announcement_link', event.target.value)}
                placeholder="/articles or https://…"
                type="text"
                value={settings.announcement_link}
              />
            </label>
            <label>
              End date and time (optional, East Africa Time)
              <input
                onChange={(event) => update('announcement_end_at', toUtcIso(event.target.value))}
                type="datetime-local"
                value={toLocalInput(settings.announcement_end_at)}
              />
            </label>
          </fieldset>

          {savedMessage && <p className="studio-form-success" role="status">{savedMessage}</p>}
          <button className="button button-primary" disabled={saving} type="submit">
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </form>
      )}
    </section>
  )
}

export default StudioSettingsPage
