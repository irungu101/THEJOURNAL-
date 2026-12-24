import { ArrowDown, ArrowUp, Check } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input, Textarea } from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import {
  THEME_PRESETS,
  backgroundPositionCss,
  communityExtras,
  overlayColor,
  resolveAppearance,
} from '../features/community/communityExtras'
import type {
  CommunityAppearance,
  CommunityThemeSettings,
  OwnerChannel,
} from '../features/community/communityExtras'
import './CommunityPage.css'

const PRESET_PREVIEWS: Record<string, CommunityThemeSettings['theme']> = {
  LILAC: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
  FOREST: { accent: '#2F6B4F', background: '#F1F7F2', surface: '#FFFFFF', text: '#1C3A2A' },
  OCEAN: { accent: '#1F5F8B', background: '#F0F6FA', surface: '#FFFFFF', text: '#16344A' },
  SUNSET: { accent: '#B5523B', background: '#FBF3EF', surface: '#FFFFFF', text: '#4A2318' },
  MIDNIGHT: { accent: '#8C7AE6', background: '#17142A', surface: '#221E3A', text: '#F2EEFF' },
}

const FALLBACK_THEME = PRESET_PREVIEWS.LILAC
const MAX_BACKGROUND_BYTES = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export default function CommunityOwnerTools({
  compact = false,
  section = 'all',
}: {
  compact?: boolean
  section?: 'all' | 'channels' | 'settings'
}) {
  const [settings, setSettings] = useState<CommunityThemeSettings | null>(null)
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [welcome, setWelcome] = useState('')
  const [emoji, setEmoji] = useState('')
  const [preset, setPreset] = useState('LILAC')
  const [backgroundColour, setBackgroundColour] = useState('')
  const [backgroundImage, setBackgroundImage] = useState('')
  const [overlayOpacity, setOverlayOpacity] = useState(55)
  const [backgroundPosition, setBackgroundPosition] =
    useState<CommunityAppearance['background_position']>('CENTER')
  const [messageStyle, setMessageStyle] = useState<CommunityAppearance['message_style']>('BUBBLE')
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [channels, setChannels] = useState<OwnerChannel[]>([])
  const [newChannel, setNewChannel] = useState('')
  const [blocked, setBlocked] = useState(false)

  const applyAppearance = useCallback((value?: Partial<CommunityAppearance> | null) => {
    const appearance = resolveAppearance(value)
    setBackgroundColour(appearance.background_color)
    setBackgroundImage(appearance.background_image_url)
    setOverlayOpacity(appearance.overlay_opacity)
    setBackgroundPosition(appearance.background_position)
    setMessageStyle(appearance.message_style)
  }, [])

  const loadAll = useCallback(async () => {
    try {
      const [settingsValue, channelData] = await Promise.all([
        communityExtras.getSettings(),
        communityExtras.getOwnerChannels(),
      ])
      setSettings(settingsValue)
      setName(settingsValue.name)
      setTagline(settingsValue.tagline)
      setWelcome(settingsValue.welcome_message)
      setEmoji(settingsValue.emoji)
      setPreset(settingsValue.theme_preset)
      applyAppearance(settingsValue.appearance)
      setChannels(channelData.results)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setBlocked(true)
    }
  }, [applyAppearance])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  if (blocked) return null

  const liveTheme = PRESET_PREVIEWS[preset] ?? settings?.theme ?? FALLBACK_THEME
  const previewBackground = backgroundColour || liveTheme.background
  const previewOverlay = overlayColor(previewBackground, overlayOpacity)
  const previewStyle: CSSProperties = {
    background: previewBackground,
    color: liveTheme.text,
    ...(backgroundImage
      ? {
          backgroundImage: `linear-gradient(${previewOverlay}, ${previewOverlay}), url("${backgroundImage}")`,
          backgroundPosition: backgroundPositionCss(backgroundPosition),
          backgroundRepeat: 'no-repeat',
          backgroundSize: 'cover',
        }
      : {}),
  }

  async function saveSettings() {
    setError('')
    setMessage('')
    setSaving(true)
    try {
      const updated = await communityExtras.updateSettings({
        name,
        tagline,
        welcome_message: welcome,
        emoji,
        theme_preset: preset,
        appearance: {
          background_color: backgroundColour.trim(),
          background_image_url: backgroundImage.trim(),
          overlay_opacity: overlayOpacity,
          background_position: backgroundPosition,
          message_style: messageStyle,
        },
      })
      setSettings(updated)
      setPreset(updated.theme_preset)
      applyAppearance(updated.appearance)
      setMessage('Community settings saved.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Settings could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function resetAppearance() {
    setError('')
    setMessage('')
    setSaving(true)
    try {
      const updated = await communityExtras.updateSettings({
        reset_appearance: true,
        theme_preset: 'LILAC',
      })
      setSettings(updated)
      setPreset(updated.theme_preset)
      applyAppearance(updated.appearance)
      setMessage('Appearance reset to the default.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Appearance could not be reset.')
    } finally {
      setSaving(false)
    }
  }

  async function handleBackgroundUpload(file: File | undefined) {
    if (!file) return
    setError('')
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError('Choose a JPEG, PNG or WebP image.')
      return
    }
    if (file.size > MAX_BACKGROUND_BYTES) {
      setError('The image is larger than 5 MB. Choose a smaller file.')
      return
    }
    setUploading(true)
    try {
      const result = await communityExtras.uploadBackgroundImage(file)
      setBackgroundImage(result.url)
      setMessage('Image uploaded. Save settings to show it to members.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The image could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  async function addChannel() {
    if (!newChannel.trim()) return
    setError('')
    try {
      await communityExtras.createChannel({ name: newChannel.trim() })
      setNewChannel('')
      await loadAll()
      setMessage('Channel created.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Channel could not be created.')
    }
  }

  async function renameChannel(channel: OwnerChannel) {
    const nextName = window.prompt('New channel name', channel.name)?.trim()
    if (!nextName || nextName === channel.name) return
    try {
      await communityExtras.updateChannel(channel.id, { name: nextName })
      await loadAll()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Channel could not be updated.')
    }
  }

  async function moveChannel(channel: OwnerChannel, direction: -1 | 1) {
    const ordered = [...channels].sort((a, b) => a.display_order - b.display_order)
    const index = ordered.findIndex((item) => item.id === channel.id)
    const target = ordered[index + direction]
    if (!target) return
    try {
      await Promise.all([
        communityExtras.updateChannel(channel.id, { display_order: target.display_order }),
        communityExtras.updateChannel(target.id, { display_order: channel.display_order }),
      ])
      await loadAll()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Channel order could not be saved.')
    }
  }

  async function toggleArchive(channel: OwnerChannel) {
    try {
      await communityExtras.updateChannel(channel.id, { is_archived: !channel.is_archived })
      await loadAll()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Channel could not be updated.')
    }
  }

  return (
    <section
      aria-labelledby={compact ? undefined : 'community-settings-title'}
      className="community-owner-tools"
    >
      {!compact && <h2 id="community-settings-title">Community look and feel</h2>}
      <p className="community-owner-note">
        The theme applies only inside the Community, never to the rest of the site. Only owners
        can change it, and every member sees the saved look.
      </p>
      {section !== 'channels' && (
        <div className="community-settings-grid">
          <div className="community-settings-form">
            <FormField label="Community name">
              <Input
                aria-label="Community name"
                onChange={(event) => setName(event.target.value)}
                value={name}
              />
            </FormField>
            <FormField label="Tagline">
              <Input
                aria-label="Tagline"
                onChange={(event) => setTagline(event.target.value)}
                value={tagline}
              />
            </FormField>
            <FormField label="Welcome message on first visit">
              <Textarea
                aria-label="Welcome message on first visit"
                onChange={(event) => setWelcome(event.target.value)}
                rows={2}
                value={welcome}
              />
            </FormField>
            <FormField label="Emoji icon">
              <Input
                aria-label="Emoji icon"
                maxLength={8}
                onChange={(event) => setEmoji(event.target.value)}
                value={emoji}
              />
            </FormField>
            <fieldset>
              <legend>Theme</legend>
              <div className="community-preset-row">
                {THEME_PRESETS.map((item) => (
                  <button
                    aria-pressed={preset === item.key}
                    className={`community-preset${preset === item.key ? ' is-active' : ''}`}
                    key={item.key}
                    onClick={() => setPreset(item.key)}
                    style={{ borderColor: preset === item.key ? item.preview : undefined }}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className="community-preset-swatch"
                      style={{ background: item.preview }}
                    />
                    {item.label}
                    {preset === item.key && <Check aria-hidden="true" size={13} />}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="community-appearance-fields">
              <legend>Chat appearance</legend>
              <p className="community-owner-note">
                Background colour, background photo, overlay strength and message style for the
                whole community.
              </p>
              <div className="community-appearance-grid">
                <div className="community-appearance-field">
                  <span>Background colour</span>
                  <div className="community-colour-row">
                    <input
                      aria-label="Background colour picker"
                      onChange={(event) => setBackgroundColour(event.target.value.toUpperCase())}
                      type="color"
                      value={
                        /^#[0-9a-fA-F]{6}$/.test(backgroundColour)
                          ? backgroundColour
                          : liveTheme.background
                      }
                    />
                    <input
                      aria-label="Background colour"
                      maxLength={7}
                      onChange={(event) => setBackgroundColour(event.target.value)}
                      placeholder={liveTheme.background}
                      type="text"
                      value={backgroundColour}
                    />
                  </div>
                </div>
                <div className="community-appearance-field">
                  <span>Image position</span>
                  <select
                    aria-label="Image position"
                    onChange={(event) =>
                      setBackgroundPosition(
                        event.target.value as CommunityAppearance['background_position'],
                      )
                    }
                    value={backgroundPosition}
                  >
                    <option value="CENTER">Center</option>
                    <option value="TOP">Top</option>
                    <option value="BOTTOM">Bottom</option>
                  </select>
                </div>
                <div className="community-appearance-field">
                  <span>Message style</span>
                  <select
                    aria-label="Message style"
                    onChange={(event) =>
                      setMessageStyle(event.target.value as CommunityAppearance['message_style'])
                    }
                    value={messageStyle}
                  >
                    <option value="BUBBLE">Bubble</option>
                    <option value="MINIMAL">Minimal</option>
                  </select>
                </div>
                <div className="community-appearance-field">
                  <span>Overlay strength: {overlayOpacity}%</span>
                  <input
                    aria-label="Overlay strength"
                    max={100}
                    min={0}
                    onChange={(event) => setOverlayOpacity(Number(event.target.value))}
                    step={5}
                    type="range"
                    value={overlayOpacity}
                  />
                </div>
              </div>
              <div className="community-appearance-image">
                <FormField
                  hint="JPEG, PNG or WebP up to 5 MB. Uploads use your image storage."
                  label="Upload background image"
                >
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="Upload background image"
                    className="community-file-input"
                    disabled={uploading}
                    onChange={(event) => {
                      void handleBackgroundUpload(event.target.files?.[0])
                      event.target.value = ''
                    }}
                    type="file"
                  />
                </FormField>
                <FormField label="Background image URL">
                  <Input
                    aria-label="Background image URL"
                    onChange={(event) => setBackgroundImage(event.target.value)}
                    placeholder="https://…"
                    type="url"
                    value={backgroundImage}
                  />
                </FormField>
                {backgroundImage && (
                  <button
                    className="button button-outline community-remove-image"
                    onClick={() => setBackgroundImage('')}
                    type="button"
                  >
                    Remove image
                  </button>
                )}
              </div>
              {uploading && <p role="status">Uploading image…</p>}
            </fieldset>

            {error && (
              <p className="community-owner-error" role="alert">
                {error}
              </p>
            )}
            <StudioSuccessNotice
              notice={message ? { message } : null}
              onDismiss={() => setMessage('')}
            />
            <div className="community-appearance-actions">
              <Button
                disabled={saving || uploading}
                loading={saving}
                onClick={() => void saveSettings()}
                type="button"
                variant="primary"
              >
                {saving ? 'Saving…' : 'Save community settings'}
              </Button>
              <Button
                disabled={saving || uploading}
                onClick={() => void resetAppearance()}
                type="button"
                variant="secondary"
              >
                Reset appearance
              </Button>
            </div>
          </div>
          <div
            aria-label="Theme preview"
            className="community-preview"
            style={previewStyle}
          >
            <span aria-hidden="true" className="community-preview-emoji">
              {emoji || '💬'}
            </span>
            <strong style={{ color: liveTheme.accent }}>{name || 'The Community'}</strong>
            <p>{tagline || 'A quiet corner for readers'}</p>
            <div
              className={`community-preview-card${messageStyle === 'MINIMAL' ? ' is-minimal' : ''}`}
              style={{
                background: messageStyle === 'MINIMAL' ? liveTheme.surface : liveTheme.surface,
                opacity: messageStyle === 'MINIMAL' ? 0.86 : 1,
              }}
            >
              <span style={{ background: liveTheme.accent }}>Send</span>
              <p>{welcome || 'Welcome to the community.'}</p>
            </div>
          </div>
        </div>
      )}

      {section !== 'settings' && (
        <>
          <h3>Channels</h3>
          <ul className="community-owner-channels">
            {[...channels]
              .sort((a, b) => a.display_order - b.display_order)
              .map((channel, index) => (
                <li key={channel.id}>
                  <span>
                    {channel.emoji} <strong>{channel.name}</strong>
                    {channel.owner_only_post ? ' · staff post only' : ''}
                    {channel.is_archived ? ' · archived' : ''}
                  </span>
                  <span className="community-channel-actions">
                    <button
                      aria-label={`Move ${channel.name} up`}
                      className="button button-outline"
                      disabled={index === 0}
                      onClick={() => void moveChannel(channel, -1)}
                      type="button"
                    >
                      <ArrowUp aria-hidden="true" size={14} />
                    </button>
                    <button
                      aria-label={`Move ${channel.name} down`}
                      className="button button-outline"
                      disabled={index === channels.length - 1}
                      onClick={() => void moveChannel(channel, 1)}
                      type="button"
                    >
                      <ArrowDown aria-hidden="true" size={14} />
                    </button>
                    <button
                      className="button button-outline"
                      onClick={() => void renameChannel(channel)}
                      type="button"
                    >
                      Rename
                    </button>
                    <button
                      className="button button-outline"
                      onClick={() => void toggleArchive(channel)}
                      type="button"
                    >
                      {channel.is_archived ? 'Restore' : 'Archive'}
                    </button>
                  </span>
                </li>
              ))}
          </ul>
          <div className="community-channel-new">
            <FormField label="New channel name">
              <Input
                aria-label="New channel name"
                onChange={(event) => setNewChannel(event.target.value)}
                value={newChannel}
              />
            </FormField>
            <Button onClick={() => void addChannel()} type="button" variant="secondary">
              Add channel
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
