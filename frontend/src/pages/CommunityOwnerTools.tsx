import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { communityExtras } from '../features/community/communityExtras'
import type {
  CommunityAuditRow,
  CommunityThemeSettings,
  OwnerChannel,
} from '../features/community/communityExtras'

const PRESETS = ['LILAC', 'FOREST', 'OCEAN', 'SUNSET', 'MIDNIGHT']

export default function CommunityOwnerTools() {
  const [settings, setSettings] = useState<CommunityThemeSettings | null>(null)
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [welcome, setWelcome] = useState('')
  const [emoji, setEmoji] = useState('')
  const [preset, setPreset] = useState('LILAC')
  const [customAccent, setCustomAccent] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [channels, setChannels] = useState<OwnerChannel[]>([])
  const [audit, setAudit] = useState<CommunityAuditRow[]>([])
  const [newChannel, setNewChannel] = useState('')
  const [blocked, setBlocked] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [settingsValue, channelData, auditData] = await Promise.all([
        communityExtras.getSettings(),
        communityExtras.getOwnerChannels(),
        communityExtras.getAudit(),
      ])
      setSettings(settingsValue)
      setName(settingsValue.name)
      setTagline(settingsValue.tagline)
      setWelcome(settingsValue.welcome_message)
      setEmoji(settingsValue.emoji)
      setPreset(settingsValue.theme_preset)
      setCustomAccent(settingsValue.custom_accent)
      setChannels(channelData.results)
      setAudit(auditData.results)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setBlocked(true)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  if (blocked) {
    return null
  }

  const preview = settings?.theme ?? { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' }
  const previewAccent = /^#[0-9A-Fa-f]{6}$/.test(customAccent) ? customAccent : preview.accent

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
        custom_accent: customAccent,
      })
      setSettings(updated)
      setCustomAccent(updated.custom_accent)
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

  async function toggleArchive(channel: OwnerChannel) {
    try {
      await communityExtras.updateChannel(channel.id, { is_archived: !channel.is_archived })
      await loadAll()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Channel could not be updated.')
    }
  }

  return (
    <section aria-labelledby="community-settings-title" className="community-owner-tools">
      <h2 id="community-settings-title">Community look and feel</h2>
      <p className="community-owner-note">
        The theme applies only inside the Community, never to the rest of the site or the chatbot.
      </p>
      <div className="community-settings-grid">
        <div className="community-settings-form">
          <label>
            Community name
            <input onChange={(event) => setName(event.target.value)} value={name} />
          </label>
          <label>
            Tagline
            <input onChange={(event) => setTagline(event.target.value)} value={tagline} />
          </label>
          <label>
            Welcome message on first visit
            <textarea onChange={(event) => setWelcome(event.target.value)} rows={2} value={welcome} />
          </label>
          <label>
            Emoji icon
            <input maxLength={8} onChange={(event) => setEmoji(event.target.value)} value={emoji} />
          </label>
          <fieldset>
            <legend>Theme</legend>
            <div className="community-preset-row">
              {PRESETS.map((item) => (
                <button
                  aria-pressed={preset === item}
                  className={`community-preset${preset === item ? ' is-active' : ''}`}
                  key={item}
                  onClick={() => setPreset(item)}
                  type="button"
                >
                  {item.charAt(0) + item.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            Custom accent color (optional)
            <div className="community-accent-row">
              <input
                maxLength={7}
                onChange={(event) => setCustomAccent(event.target.value)}
                placeholder="#6D4AA6"
                value={customAccent}
              />
              <input
                aria-label="Pick accent color"
                onChange={(event) => setCustomAccent(event.target.value.toUpperCase())}
                type="color"
                value={/^#[0-9A-Fa-f]{6}$/.test(customAccent) ? customAccent : '#6D4AA6'}
              />
            </div>
          </label>
          {error && <p className="community-owner-error" role="alert">{error}</p>}
          {message && <p className="community-owner-success" role="status">{message}</p>}
          <button className="button button-primary" disabled={saving} onClick={() => void saveSettings()} type="button">
            {saving ? 'Saving…' : 'Save community settings'}
          </button>
        </div>
        <div
          aria-label="Theme preview"
          className="community-preview"
          style={{ background: preview.background, color: preview.text }}
        >
          <span className="community-preview-emoji" aria-hidden="true">{emoji || '💬'}</span>
          <strong style={{ color: previewAccent }}>{name || 'The Community'}</strong>
          <p>{tagline || 'A quiet corner for readers'}</p>
          <div className="community-preview-card" style={{ background: preview.surface }}>
            <span style={{ background: previewAccent }}>Send</span>
            <p>{welcome || 'Welcome to the community.'}</p>
          </div>
        </div>
      </div>

      <h3>Channels</h3>
      <ul className="community-owner-channels">
        {channels.map((channel) => (
          <li key={channel.id}>
            <span>
              {channel.emoji} <strong>{channel.name}</strong>
              {channel.owner_only_post ? ' · staff post only' : ''}
              {channel.slow_mode_seconds ? ` · slow mode ${channel.slow_mode_seconds}s` : ''}
              {channel.is_archived ? ' · archived' : ''}
            </span>
            <button className="button button-outline" onClick={() => void toggleArchive(channel)} type="button">
              {channel.is_archived ? 'Restore' : 'Archive'}
            </button>
          </li>
        ))}
      </ul>
      <div className="community-channel-new">
        <label>
          New channel name
          <input onChange={(event) => setNewChannel(event.target.value)} value={newChannel} />
        </label>
        <button className="button button-outline" onClick={() => void addChannel()} type="button">
          Add channel
        </button>
      </div>

      <h3>Moderation log</h3>
      {audit.length === 0 ? (
        <p className="community-owner-note">Moderation actions will be listed here.</p>
      ) : (
        <div className="studio-data-table-wrap">
          <table className="studio-data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Target</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {audit.slice(0, 25).map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.created_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}</td>
                  <td>{row.actor}</td>
                  <td>{row.action.replaceAll('_', ' ')}</td>
                  <td>{row.target_user || (row.target_message_id ? `Message #${row.target_message_id}` : '—')}</td>
                  <td>{row.reason || row.detail || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
