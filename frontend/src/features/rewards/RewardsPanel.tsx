import { ArrowRight, Gift, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../auth/apiClient'
import { rewardsApi } from './rewardsApi'
import type { MyRewards, RewardStatus } from './rewardsApi'
import './Rewards.css'

function formatDate(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(date)
}

export function rewardStatusLabel(status: RewardStatus | undefined) {
  switch (status) {
    case 'ACTIVE':
      return 'Active'
    case 'USED_UP':
      return 'Used up'
    case 'EXPIRED':
      return 'Expired'
    case 'REVOKED':
      return 'Revoked'
    default:
      return 'Active'
  }
}

export function rewardStatusClass(status: RewardStatus | undefined) {
  return `reward-status is-${(status || 'ACTIVE').toLowerCase()}`
}

function historyStatus(item: { status?: RewardStatus; revoked_at: string | null; expires_at: string | null; kind: string; credits_remaining?: number }): RewardStatus {
  if (item.status) return item.status
  if (item.revoked_at) return 'REVOKED'
  if (item.kind === 'CREDITS' && item.credits_remaining === 0) return 'USED_UP'
  if (item.expires_at && new Date(item.expires_at).getTime() < Date.now()) return 'EXPIRED'
  return 'ACTIVE'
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
      setMessage(result.detail || 'Code applied. Your reward is ready.')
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
        <Gift aria-hidden="true" size={15} /> Have a code?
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

const BANNER_KEY = 'reader.rewards.bannerSeen'

export function RewardsPanel() {
  const [data, setData] = useState<MyRewards | null>(null)
  const [error, setError] = useState('')
  const [bannerDismissed, setBannerDismissed] = useState(false)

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

  const activeHistory = data?.history.filter((item) => historyStatus(item) === 'ACTIVE') ?? []
  const latestActive = activeHistory[0] ?? null
  const bannerKey = latestActive ? `${latestActive.id}:${latestActive.created_at}` : ''

  useEffect(() => {
    if (!bannerKey) {
      setBannerDismissed(false)
      return
    }
    try {
      setBannerDismissed(window.localStorage.getItem(BANNER_KEY) === bannerKey)
    } catch {
      setBannerDismissed(false)
    }
  }, [bannerKey])

  function dismissBanner() {
    setBannerDismissed(true)
    try {
      if (bannerKey) window.localStorage.setItem(BANNER_KEY, bannerKey)
    } catch {
      // Storage can be unavailable in private browsing; dismissing still works.
    }
  }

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

  const passActive = Boolean(data.active_pass_expires_at)
  const creditsActive = data.credit_balance > 0
  const bannerText = latestActive
    ? latestActive.kind === 'PASS'
      ? `${latestActive.pass_days ?? 0} free membership day${latestActive.pass_days === 1 ? '' : 's'}`
      : latestActive.kind === 'CREDITS'
        ? `${latestActive.credits_granted} free article credit${latestActive.credits_granted === 1 ? '' : 's'}`
        : 'complimentary article access'
    : ''

  return (
    <div className="rewards-panel">
      {latestActive && !bannerDismissed && (
        <div className="rewards-banner" role="status">
          <Sparkles aria-hidden="true" size={16} />
          <span>
            <strong>New reward added: {bannerText}.</strong> It is already active on your account.
          </span>
          <button aria-label="Dismiss reward banner" onClick={dismissBanner} type="button">
            <X aria-hidden="true" size={16} />
          </button>
        </div>
      )}

      <section aria-labelledby="how-rewards-work-title" className="rewards-how">
        <h3 id="how-rewards-work-title">How rewards work</h3>
        <ol className="rewards-steps">
          <li>
            <span aria-hidden="true">1</span>
            <div>
              <strong>You receive a reward or a code</strong>
              <small>From the publication or as a gift code.</small>
            </div>
          </li>
          <li>
            <span aria-hidden="true">2</span>
            <div>
              <strong>It is added to your account right away</strong>
              <small>No claiming step needed.</small>
            </div>
          </li>
          <li>
            <span aria-hidden="true">3</span>
            <div>
              <strong>Use it</strong>
              <small>Read paid articles with your pass or credits.</small>
            </div>
          </li>
        </ol>
      </section>

      <p className="rewards-note">
        Rewards are complimentary gifts and are never counted as revenue.
      </p>

      <div className="rewards-cards">
        <div className="rewards-card">
          <header>
            <span className="eyebrow">Free membership days</span>
            <span className={rewardStatusClass(passActive ? 'ACTIVE' : 'EXPIRED')}>
              {passActive ? 'Active' : 'Not active'}
            </span>
          </header>
          <strong>{data.pass_days_granted}</strong>
          <p>
            {data.active_pass_expires_at
              ? `Active until ${formatDate(data.active_pass_expires_at)}`
              : data.pass_days_granted > 0
                ? 'Your free days have ended. New rewards appear here.'
                : 'No free membership days yet.'}
          </p>
          <Link className="rewards-card-link" to="/articles?access=paid">
            Browse paid articles <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </div>
        <div className="rewards-card">
          <header>
            <span className="eyebrow">Free-article credits</span>
            <span className={rewardStatusClass(creditsActive ? 'ACTIVE' : 'USED_UP')}>
              {creditsActive ? 'Active' : 'Used up'}
            </span>
          </header>
          <strong>{data.credit_balance}</strong>
          <p>
            {creditsActive
              ? `${data.credit_balance} credit${data.credit_balance === 1 ? '' : 's'} left${
                  data.credit_expires_at ? `, expires ${formatDate(data.credit_expires_at)}` : ''
                }`
              : 'Use a credit on any paid article.'}
          </p>
          <Link className="rewards-card-link" to="/articles?access=paid">
            Use on an article <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </div>
      </div>

      <RedeemCodeBox onRedeemed={() => void load()} />

      <h3>Reward history</h3>
      {data.history.length === 0 ? (
        <p className="reader-empty-state">Rewards from the publication will appear here.</p>
      ) : (
        <ul className="rewards-history">
          {data.history.map((item) => {
            const status = historyStatus(item)
            return (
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
                    {item.note ? ` · ${item.note}` : ''}
                  </span>
                </div>
                <span className={rewardStatusClass(status)}>{rewardStatusLabel(status)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
