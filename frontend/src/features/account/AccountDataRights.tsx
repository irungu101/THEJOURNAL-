import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../auth/apiClient'
import { Button, FormField, Input } from '../../components/ui/StudioForm'
import { deleteMyAccount, downloadMyData } from './dataRightsApi'

function AccountDataRights() {
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState<'download' | 'delete' | ''>('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function handleDownload() {
    setBusy('download')
    setError('')
    setMessage('')
    try {
      await downloadMyData()
      setMessage('Your data file has been downloaded.')
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Your data could not be downloaded right now. Please try again.',
      )
    } finally {
      setBusy('')
    }
  }

  async function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!password) {
      setError('Enter your password to delete your account.')
      return
    }
    if (!confirmed) {
      setError('Tick the box to confirm you want to delete your account.')
      return
    }
    setBusy('delete')
    try {
      await deleteMyAccount(password)
      window.location.assign('/')
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Your account could not be deleted right now. Please try again.',
      )
      setBusy('')
    }
  }

  return (
    <div className="reader-record-card account-form-card account-data-rights">
      <div>
        <h3>Your data</h3>
        <p className="reader-payment-help">
          Download a copy of your account data, or delete your account. Deleting
          your account removes your name, email and messages. Payment, order and
          ticket records stay for accounting, with your personal details removed.
          Active membership passes get no refund. The owner account cannot be
          deleted here.
        </p>
      </div>
      <Button
        loading={busy === 'download'}
        onClick={() => void handleDownload()}
        type="button"
        variant="secondary"
      >
        Download my data
      </Button>
      <form noValidate onSubmit={(event) => void handleDelete(event)}>
        <FormField label="Password to confirm deletion">
          <Input
            aria-label="Password to confirm deletion"
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            value={password}
          />
        </FormField>
        <label className="account-delete-confirm" htmlFor="account-delete-confirm">
          <input
            checked={confirmed}
            id="account-delete-confirm"
            onChange={(event) => setConfirmed(event.target.checked)}
            type="checkbox"
          />
          <span>I understand this cannot be undone and active passes get no refund.</span>
        </label>
        {error && (
          <p className="studio-form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="account-form-success" role="status">
            {message}
          </p>
        )}
        <Button loading={busy === 'delete'} type="submit" variant="danger">
          Delete my account
        </Button>
      </form>
    </div>
  )
}

export default AccountDataRights
