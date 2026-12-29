import { RefreshCw, UserCog, UserX } from 'lucide-react'
import { useCallback, useContext, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { getJson, patchJson, postJson, ApiError } from '../features/auth/apiClient'
import { AuthContext } from '../features/auth/auth-context'
import { studioApi } from '../features/studio/studioApi'
import { Button, FormField, Input, Textarea } from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { StudioPageHeader } from '../components/ui/StudioPageHeader'
import { STUDIO_PAGE_DESCRIPTIONS } from '../features/studio/studioPageDescriptions'
import './StudioTeamPage.css'

interface ManagerRow {
  id: number
  userId: number
  email: string
  displayName: string
  isPrimaryOwner: boolean
  isActive: boolean
  grantedAt: string
}

interface ManagerResponse {
  id: number
  user_id: number
  email: string
  display_name: string
  is_primary_owner: boolean
  is_active: boolean
  granted_at: string
}

function mapManager(row: ManagerResponse): ManagerRow {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    isPrimaryOwner: row.is_primary_owner,
    isActive: row.is_active,
    grantedAt: row.granted_at,
  }
}

function StudioTeamPage() {
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null
  const isOwner = Boolean(user && (user.isPlatformOwner || user.isPrimaryOwner))
  const [managers, setManagers] = useState<ManagerRow[]>([])
  const [email, setEmail] = useState('')
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ message: string } | null>(null)

  const loadManagers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const rows = await getJson<ManagerResponse[]>('/auth/managers/')
      setManagers(rows.filter((row) => row.is_active).map(mapManager))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The team list could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadManagers()
  }, [loadManagers])

  async function addStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail) {
      setError('Enter the email address of the reader you want to add.')
      return
    }
    setBusy(true)
    setError('')
    setNotice(null)
    try {
      const found = await studioApi.getReaders({ search: cleanEmail, pageSize: 10 })
      const reader = found.results.find(
        (item) => item.email.trim().toLowerCase() === cleanEmail,
      )
      if (!reader) {
        setError('No reader account uses that email yet. Ask them to sign up first.')
        return
      }
      await postJson('/auth/managers/', { user: reader.id })
      setNotice({ message: 'Staff access added.' })
      setEmail('')
      setReason('')
      await loadManagers()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Staff access could not be added.')
    } finally {
      setBusy(false)
    }
  }

  async function removeManager(manager: ManagerRow) {
    const label = `Remove staff access for ${manager.displayName || manager.email}?`
    if (!window.confirm(label)) return
    setBusy(true)
    setError('')
    setNotice(null)
    try {
      await patchJson(`/auth/managers/${manager.id}/`, { is_active: false })
      setNotice({ message: 'Staff access removed.' })
      await loadManagers()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Staff access could not be removed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="studio-team-title" className="studio-section-page studio-team-page">
      <StudioPageHeader
        description={STUDIO_PAGE_DESCRIPTIONS.team}
        eyebrow="Settings"
        title={
          <>
            <UserCog aria-hidden="true" size={22} /> Team
          </>
        }
        titleId="studio-team-title"
      />

      <StudioSuccessNotice notice={notice} onDismiss={() => setNotice(null)} />
      {error && (
        <p className="studio-membership-error" role="alert">
          {error}
        </p>
      )}

      {isOwner && (
        <form className="studio-team-form studio-membership-panel" onSubmit={addStaff}>
          <h2>Add a staff member</h2>
          <p className="studio-team-help">They must have a reader account first.</p>
          <FormField hint="Use the email address on their reader account." label="Email address">
            <Input
              autoComplete="off"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
              type="email"
              value={email}
            />
          </FormField>
          <FormField hint="Only you can see this note." label="Note (optional)">
            <Textarea
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              value={reason}
            />
          </FormField>
          <Button disabled={busy} type="submit">
            Add staff
          </Button>
        </form>
      )}

      <div className="studio-team-list studio-membership-panel">
        <header className="studio-membership-panel-heading">
          <div>
            <h2>Current team</h2>
            <p>Active owners and staff accounts.</p>
          </div>
          <button
            className="studio-membership-secondary"
            disabled={loading}
            onClick={() => void loadManagers()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={14} /> Refresh
          </button>
        </header>
        {loading && <p role="status">Loading the team…</p>}
        {!loading && managers.length === 0 && (
          <p className="studio-team-help">No active staff accounts yet.</p>
        )}
        <ul>
          {managers.map((manager) => (
            <li key={manager.id}>
              <span>
                <strong>{manager.displayName || manager.email}</strong>
                <small>
                  {manager.email} · {manager.isPrimaryOwner ? 'Owner' : 'Staff'}
                </small>
              </span>
              {isOwner && !manager.isPrimaryOwner && (
                <button
                  className="studio-membership-secondary"
                  disabled={busy}
                  onClick={() => void removeManager(manager)}
                  type="button"
                >
                  <UserX aria-hidden="true" size={14} /> Remove access
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default StudioTeamPage
