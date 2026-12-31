import { STUDIO_PAGE_DESCRIPTIONS } from '../features/studio/studioPageDescriptions'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  Switch,
  Textarea,
} from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import type { PublicSiteSettings, StudioSiteSettings } from '../features/site/siteSettingsApi'
import { usePageMeta } from '../hooks/usePageMeta'
import TwoFactorSettings from '../features/auth/TwoFactorSettings'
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

function PublicFlagStatus({
  label,
  enabled,
  error,
}: {
  label: string
  enabled: boolean | undefined
  error: string
}) {
  return (
    <p className="studio-settings-live-status" role="status">
      {typeof enabled === 'boolean'
        ? `Public site right now: ${label} is ${enabled ? 'ON' : 'OFF'}`
        : error || 'Checking the public site…'}
    </p>
  )
}

function StudioSettingsPage() {
  usePageMeta('Studio settings — The Journal', 'Site settings, feature switches and announcement banner.')
  const [settings, setSettings] = useState<StudioSiteSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadingSeo, setUploadingSeo] = useState(false)
  const [stepUpPassword, setStepUpPassword] = useState('')
  const [needStepUp, setNeedStepUp] = useState(false)
  const [publicSettings, setPublicSettings] = useState<PublicSiteSettings | null>(null)
  const [publicError, setPublicError] = useState('')

  async function readPublicSettings() {
    try {
      const value = await siteSettingsApi.getPublic()
      setPublicSettings(value)
      setPublicError('')
    } catch {
      setPublicError('The public site could not be checked right now.')
    }
  }

  useEffect(() => {
    void readPublicSettings()
  }, [])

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

  async function handleBannerUpload(file: File | undefined) {
    if (!file) return
    setError('')
    setSavedMessage('')
    setUploading(true)
    try {
      const result = await siteSettingsApi.uploadStudioBanner(file)
      update('studio_banner_url', result.url)
      setSavedMessage('Banner uploaded. Choose Save settings to keep it.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The banner could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  async function handleSeoImageUpload(file: File | undefined) {
    if (!file) return
    setError('')
    setSavedMessage('')
    setUploadingSeo(true)
    try {
      const result = await siteSettingsApi.uploadStudioImage(file, 'site-share')
      update('seo_image_url', result.url)
      setSavedMessage('Share image uploaded. Choose Save settings to keep it.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The share image could not be uploaded.')
    } finally {
      setUploadingSeo(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings) return
    setError('')
    setSavedMessage('')
    setSaving(true)
    try {
      const updated = await siteSettingsApi.updateStudio({
        ...(stepUpPassword ? { current_password: stepUpPassword } : {}),
        site_name: settings.site_name,
        tagline: settings.tagline,
        events_enabled: settings.events_enabled,
        shop_enabled: settings.shop_enabled,
        announcement_text: settings.announcement_text,
        announcement_link: settings.announcement_link,
        announcement_enabled: settings.announcement_enabled,
        announcement_end_at: settings.announcement_end_at,
        studio_banner_url: settings.studio_banner_url,
        creator_name: settings.creator_name ?? '',
        creator_bio: settings.creator_bio ?? '',
        seo_title: settings.seo_title ?? '',
        seo_description: settings.seo_description ?? '',
        seo_image_url: settings.seo_image_url ?? '',
        owner_notification_email: settings.owner_notification_email,
        usd_rate_kes: settings.usd_rate_kes ?? '129.00',
        usd_markup_percent: settings.usd_markup_percent ?? '20.00',
        usd_display_enabled: settings.usd_display_enabled ?? true,
      })
      setSettings(updated)
      setStepUpPassword('')
      setNeedStepUp(false)
      await readPublicSettings()
      setSavedMessage(
        !updated.shop_enabled
          ? 'Saved. The public site now hides the shop.'
          : !updated.events_enabled
            ? 'Saved. The public site now hides events.'
            : 'Saved. The public site now shows the shop and events.',
      )
    } catch (caught) {
      if (caught instanceof ApiError && caught.stepUpRequired) {
        setNeedStepUp(true)
        setError('Enter your password to confirm this change.')
      } else {
        setError(caught instanceof ApiError ? caught.message : 'Settings could not be saved.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="studio-section-page studio-settings-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Site controls</span>
        <h1>Settings</h1>
        <p>{STUDIO_PAGE_DESCRIPTIONS.siteSettings}</p>
      </header>

      <StudioSuccessNotice
        notice={savedMessage ? { message: savedMessage } : null}
        onDismiss={() => setSavedMessage('')}
      />

      {loading && <p role="status">Loading settings…</p>}
      {error && <p className="studio-form-error" role="alert">{error}</p>}
      {needStepUp && (
        <div className="studio-settings-step-up">
          <FormField
            hint="Needed for account actions and changing the owner notification email. Valid for 10 minutes."
            label="Your password"
          >
            <Input
              autoComplete="current-password"
              onChange={(event) => setStepUpPassword(event.target.value)}
              placeholder="Confirm with your password"
              type="password"
              value={stepUpPassword}
            />
          </FormField>
        </div>
      )}

      {settings && (
        <form
          className="studio-settings-form studio-form-stack"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          <FormSection title="Site identity">
            <div className="studio-form-grid">
              <FormField label="Site name" required>
                <Input
                  maxLength={120}
                  onChange={(event) => update('site_name', event.target.value)}
                  required
                  type="text"
                  value={settings.site_name}
                />
              </FormField>
              <FormField label="Tagline">
                <Input
                  maxLength={200}
                  onChange={(event) => update('tagline', event.target.value)}
                  type="text"
                  value={settings.tagline}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection
            description="Shown at the top of the Studio overview. Leave it empty to use the default studio photo."
            title="Studio banner"
          >
            {settings.studio_banner_url && (
              <img
                alt="Studio banner preview"
                className="studio-banner-preview"
                loading="lazy"
                src={settings.studio_banner_url}
              />
            )}
            <div className="studio-form-grid">
              <FormField
                hint="Upload a wide photo. It is saved in your image storage."
                label="Upload a photo"
              >
                <Input
                  accept="image/*"
                  disabled={uploading}
                  onChange={(event) => void handleBannerUpload(event.target.files?.[0])}
                  type="file"
                />
              </FormField>
              <FormField hint="Or paste a link to an image." label="Image URL">
                <Input
                  maxLength={500}
                  onChange={(event) => update('studio_banner_url', event.target.value)}
                  placeholder="https://…"
                  type="url"
                  value={settings.studio_banner_url}
                />
              </FormField>
            </div>
            {uploading && <p role="status">Uploading…</p>}
            {settings.studio_banner_url && (
              <Button
                onClick={() => update('studio_banner_url', '')}
                type="button"
                variant="secondary"
              >
                Reset to default
              </Button>
            )}
          </FormSection>

          <FormSection
            description="Turn a feature off to hide it publicly and stop new purchases. Existing records stay available."
            title="Feature switches"
          >
            <Switch
              checked={settings.events_enabled}
              description="When off, events are hidden and new ticket sales stop. Existing tickets still open."
              label="Events"
              onChange={(checked) => update('events_enabled', checked)}
            />
            <PublicFlagStatus
              error={publicError}
              enabled={publicSettings?.eventsEnabled}
              label="Events"
            />
            <Switch
              checked={settings.shop_enabled}
              description="When off, the shop is hidden and new checkout stops. Existing orders stay viewable."
              label="Shop"
              onChange={(checked) => update('shop_enabled', checked)}
            />
            <PublicFlagStatus
              error={publicError}
              enabled={publicSettings?.shopEnabled}
              label="Shop"
            />
          </FormSection>

          <FormSection
            description="Update the rate when it changes. USD amounts are estimates for visitors; payments are always charged in KES."
            title="Currency display"
          >
            <Switch
              checked={settings.usd_display_enabled ?? true}
              description="Show estimated USD amounts next to Kenyan shilling prices. Checkout always charges KES."
              label="USD display"
              onChange={(checked) => update('usd_display_enabled', checked)}
            />
            <div className="studio-form-grid">
              <FormField hint="KES per 1 USD. Update the rate when it changes." label="USD rate (KES per 1 USD)">
                <Input
                  inputMode="decimal"
                  min="0.01"
                  onChange={(event) => update('usd_rate_kes', event.target.value)}
                  step="0.01"
                  type="number"
                  value={settings.usd_rate_kes ?? '129.00'}
                />
              </FormField>
              <FormField hint="Estimate only. Payments are always charged in KES." label="USD markup percent">
                <Input
                  inputMode="decimal"
                  min="0"
                  onChange={(event) => update('usd_markup_percent', event.target.value)}
                  step="0.01"
                  type="number"
                  value={settings.usd_markup_percent ?? '20.00'}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection
            description="Shown near the bottom of the home page once both fields are filled. Leave both empty to hide the band."
            title="Meet the writer"
          >
            <div className="studio-form-grid">
              <FormField label="Writer name">
                <Input
                  maxLength={120}
                  onChange={(event) => update('creator_name', event.target.value)}
                  placeholder="Your name"
                  type="text"
                  value={settings.creator_name ?? ''}
                />
              </FormField>
              <FormField
                hint="One or two short sentences. Up to 600 characters."
                label="Short bio"
                wide
              >
                <Textarea
                  maxLength={600}
                  onChange={(event) => update('creator_bio', event.target.value)}
                  placeholder="A short note about you and your writing."
                  rows={3}
                  value={settings.creator_bio ?? ''}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection
            description="Where new paid order alerts are sent. Leave it empty to use the primary owner's email address."
            title="Shop order notifications"
          >
            <div className="studio-form-grid">
              <FormField label="Owner notification email">
                <Input
                  maxLength={254}
                  onChange={(event) =>
                    update('owner_notification_email', event.target.value)
                  }
                  placeholder="orders@example.com"
                  type="email"
                  value={settings.owner_notification_email ?? ''}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection
            description="Used for pages that have no title, description or share image of their own. Shared links never include paid story text."
            title="Default SEO"
          >
            <div className="studio-form-grid">
              <FormField hint="Up to 200 characters." label="Default SEO title">
                <Input
                  maxLength={200}
                  onChange={(event) => update('seo_title', event.target.value)}
                  placeholder={settings.site_name}
                  type="text"
                  value={settings.seo_title ?? ''}
                />
              </FormField>
              <FormField
                hint="Up to 320 characters. Keep it short and clear."
                label="Default SEO description"
                wide
              >
                <Textarea
                  maxLength={320}
                  onChange={(event) => update('seo_description', event.target.value)}
                  placeholder={settings.tagline}
                  rows={3}
                  value={settings.seo_description ?? ''}
                />
              </FormField>
              <FormField hint="Upload a wide image or paste a link." label="Share image">
                <Input
                  accept="image/*"
                  disabled={uploadingSeo}
                  onChange={(event) => void handleSeoImageUpload(event.target.files?.[0])}
                  type="file"
                />
              </FormField>
              <FormField label="Share image URL">
                <Input
                  maxLength={500}
                  onChange={(event) => update('seo_image_url', event.target.value)}
                  placeholder="https://…"
                  type="url"
                  value={settings.seo_image_url ?? ''}
                />
              </FormField>
            </div>
            {uploadingSeo && <p role="status">Uploading share image…</p>}
            {settings.seo_image_url && (
              <img
                alt="Default share image preview"
                className="studio-banner-preview"
                loading="lazy"
                src={settings.seo_image_url}
              />
            )}
          </FormSection>

          <FormSection title="Announcement banner">
            <Switch
              checked={settings.announcement_enabled}
              description="Visitors can dismiss the banner; it stays hidden for them."
              label="Show banner"
              onChange={(checked) => update('announcement_enabled', checked)}
            />
            <div className="studio-form-grid">
              <FormField label="Banner text" wide>
                <Input
                  maxLength={300}
                  onChange={(event) => update('announcement_text', event.target.value)}
                  type="text"
                  value={settings.announcement_text}
                />
              </FormField>
              <FormField label="Banner link (optional)">
                <Input
                  maxLength={500}
                  onChange={(event) => update('announcement_link', event.target.value)}
                  placeholder="/articles or https://…"
                  type="text"
                  value={settings.announcement_link}
                />
              </FormField>
              <FormField
                hint="Shown in East Africa Time (Nairobi). Leave blank to keep the banner visible until you turn it off."
                label="End date and time (optional, East Africa Time)"
              >
                <Input
                  onChange={(event) => update('announcement_end_at', toUtcIso(event.target.value))}
                  type="datetime-local"
                  value={toLocalInput(settings.announcement_end_at)}
                />
              </FormField>
            </div>
          </FormSection>

          <ActionBar>
            <Button loading={saving} type="submit">
              {saving ? 'Saving…' : 'Save settings'}
            </Button>
          </ActionBar>
        </form>
      )}
      <TwoFactorSettings />
    </section>
  )
}

export default StudioSettingsPage