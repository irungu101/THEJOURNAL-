import { Gift, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../auth/apiClient'
import { rewardsApi } from './rewardsApi'
import type { MyRewards } from './rewardsApi'
import './Rewards.css'

function formatDate(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(date)
}

export function RedeemCodeBox({ onRedeemed }: { onRedeemed?: () => void }) {
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!code.trim()) {
      setError('Enter a gift code.')
      return
    }
    setBusy(true)
    try {
      const result = await rewardsApi.redeemGiftCode(code.trim())
      setMessage(result.detail || 'Gift code redeemed. Your reward is ready.')
      setCode('')
      onRedeemed?.()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That gift code could not be redeemed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="redeem-code-box" onSubmit={(event) => void submit(event)}>
      <label htmlFor="redeem-code-input">
        <Gift aria-hidden="true" size={15} /> Redeem a gift code
      </label>
      <div className="redeem-code-row">
        <input
          autoCapitalize="characters"
          id="redeem-code-input"
          onChange={(event) => setCode(event.target.value)}
          placeholder="XXXX-XXXX-XX"
          value={code}
        />
        <button className="button button-outline" disabled={busy} type="submit">
          {busy ? 'Redeeming…' : 'Redeem'}
        </button>
      </div>
      {message && <p className="redeem-code-success" role="status">{message}</p>}
      {error && <p className="redeem-code-error" role="alert">{error}</p>}
    </form>
  )
}

export function RewardsPanel() {
  const [data, setData] = useState<MyRewards | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const value = await rewardsApi.myRewards()
      setData(value)
      setError('')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Your rewards could not be loaded right now.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (error) {
    return (
      <div className="rewards-panel" role="alert">
        <p>{error}</p>
        <button className="button button-outline" onClick={() => void load()} type="button">
          Try again
        </button>
      </div>
    )
  }

  if (!data) {
    return <p role="status">Loading your rewards…</p>
  }

  return (
    <div className="rewards-panel">
      <p className="rewards-note">
        Rewards are complimentary gifts and are never counted as revenue.
      </p>
      <div className="rewards-cards">
        <div className="rewards-card">
          <span className="eyebrow">Pass days granted</span>
          <strong>{data.pass_days_granted}</strong>
          <p>
            {data.active_pass_expires_at
              ? `Pass active until ${formatDate(data.active_pass_expires_at)}`
              : 'No active pass right now.'}
          </p>
        </div>
        <div className="rewards-card">
          <span className="eyebrow">Article credits</span>
          <strong>{data.credit_balance}</strong>
          <p>
            {data.credit_balance > 0
              ? data.credit_expires_at
                ? `Use before ${formatDate(data.credit_expires_at)}`
                : 'No expiry date.'
              : 'Use a credit on any paid article.'}
          </p>
        </div>
      </div>

      <RedeemCodeBox onRedeemed={() => void load()} />

      <h3>Reward history</h3>
      {data.history.length === 0 ? (
        <p className="reader-empty-state">Rewards from the publication will appear here.</p>
      ) : (
        <ul className="rewards-history">
          {data.history.map((item) => (
            <li key={item.id}>
              <Sparkles aria-hidden="true" size={14} />
              <div>
                <strong>
                  {item.kind === 'PASS' && `Free pass · ${item.pass_days} day${item.pass_days === 1 ? '' : 's'}`}
                  {item.kind === 'ARTICLES' && `Free articles · ${item.articles.join(', ') || 'Article access'}`}
                  {item.kind === 'CREDITS' && `Article credits · ${item.credits_granted} granted`}
                </strong>
                <span>
                  {formatDate(item.created_at)}
                  {item.revoked_at ? ' · Revoked' : ''}
                  {item.note ? ` · ${item.note}` : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
