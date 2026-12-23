import { ArrowDown, ArrowUp, Check } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input, Textarea } from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { THEME_PRESETS, communityExtras } from '../features/community/communityExtras'
import type { CommunityThemeSettings, OwnerChannel } from '../features/community/communityExtras'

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
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [channels, setChannels] = useState<OwnerChannel[]>([])
  const [newChannel, setNewChannel] = useState('')
  const [blocked, setBlocked] = useState(false)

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
      setChannels(channelData.results)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setBlocked(true)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  if (blocked) return null

  const preview = settings?.theme ?? { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' }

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
      })
      setSettings(updated)
      setMessage('Community settings saved.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Settings could not be saved.')
    } finally {
      setSaving(false)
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
    <section aria-labelledby={compact ? undefined : 'community-settings-title'} className="community-owner-tools">
      {!compact && <h2 id="community-settings-title">Community look and feel</h2>}
      <p className="community-owner-note">
        The theme applies only inside the Community, never to the rest of the site.
      </p>
      {section !== 'channels' && (
      <div className="community-settings-grid">
        <div className="community-settings-form">
          <FormField label="Community name">
            <Input aria-label="Community name" onChange={(event) => setName(event.target.value)} value={name} />
          </FormField>
          <FormField label="Tagline">
            <Input aria-label="Tagline" onChange={(event) => setTagline(event.target.value)} value={tagline} />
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
                  <span className="community-preset-swatch" style={{ background: item.preview }} aria-hidden="true" />
                  {item.label}
                  {preset === item.key && <Check size={13} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </fieldset>
          {error && <p className="community-owner-error" role="alert">{error}</p>}
          <StudioSuccessNotice
            notice={message ? { message } : null}
            onDismiss={() => setMessage('')}
          />
          <Button disabled={saving} loading={saving} onClick={() => void saveSettings()} type="button" variant="primary">
            {saving ? 'Saving…' : 'Save community settings'}
          </Button>
        </div>
        <div
          aria-label="Theme preview"
          className="community-preview"
          style={{ background: preview.background, color: preview.text }}
        >
          <span className="community-preview-emoji" aria-hidden="true">{emoji || '💬'}</span>
          <strong style={{ color: preview.accent }}>{name || 'The Community'}</strong>
          <p>{tagline || 'A quiet corner for readers'}</p>
          <div className="community-preview-card" style={{ background: preview.surface }}>
            <span style={{ background: preview.accent }}>Send</span>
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
                  <ArrowUp size={14} aria-hidden="true" />
                </button>
                <button
                  aria-label={`Move ${channel.name} down`}
                  className="button button-outline"
                  disabled={index === channels.length - 1}
                  onClick={() => void moveChannel(channel, 1)}
                  type="button"
                >
                  <ArrowDown size={14} aria-hidden="true" />
                </button>
                <button className="button button-outline" onClick={() => void renameChannel(channel)} type="button">
                  Rename
                </button>
                <button className="button button-outline" onClick={() => void toggleArchive(channel)} type="button">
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
