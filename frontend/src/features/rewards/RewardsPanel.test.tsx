import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rewardsApi } from './rewardsApi'
import { RedeemCodeBox, RewardsPanel } from './RewardsPanel'

afterEach(() => {
  vi.restoreAllMocks()
  try {
    window.localStorage?.clear()
  } catch {
    // Storage is optional in the test environment.
  }
})

describe('RedeemCodeBox', () => {
  it('shows the Have a code box and a friendly applied message', async () => {
    vi.spyOn(rewardsApi, 'redeemGiftCode').mockResolvedValue({
      detail: 'Code applied: you received 7 days of membership.',
      kind: 'PASS',
      pass_days: 7,
      credits: 0,
    })
    render(<RedeemCodeBox />)
    expect(screen.getByText(/Have a code\?/i)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Have a code\?/i), {
      target: { value: 'THANKS7' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Redeem' }))
    expect(
      await screen.findByText('Code applied: you received 7 days of membership.'),
    ).toBeInTheDocument()
  })
})

describe('RewardsPanel', () => {
  it('shows the three steps, reward cards with status chips, the banner and history statuses', async () => {
    vi.spyOn(rewardsApi, 'myRewards').mockResolvedValue({
      pass_days_granted: 14,
      active_pass_expires_at: '2026-02-10T10:00:00Z',
      active_pass_complimentary: true,
      credit_balance: 3,
      credit_expires_at: '2026-03-01T10:00:00Z',
      history: [
        {
          id: 21,
          kind: 'CREDITS',
          status: 'ACTIVE',
          pass_days: null,
          plan: null,
          articles: [],
          credits_granted: 3,
          credits_remaining: 3,
          expires_at: '2026-03-01T10:00:00Z',
          note: '',
          created_at: '2026-01-15T10:00:00Z',
          revoked_at: null,
        },
        {
          id: 22,
          kind: 'PASS',
          status: 'ACTIVE',
          pass_days: 14,
          plan: null,
          articles: [],
          credits_granted: 0,
          credits_remaining: 0,
          expires_at: null,
          note: '',
          created_at: '2026-01-01T10:00:00Z',
          revoked_at: null,
        },
        {
          id: 23,
          kind: 'CREDITS',
          status: 'USED_UP',
          pass_days: null,
          plan: null,
          articles: [],
          credits_granted: 1,
          credits_remaining: 0,
          expires_at: null,
          note: '',
          created_at: '2025-12-01T10:00:00Z',
          revoked_at: null,
        },
      ],
      credit_uses: [],
    })

    render(
      <MemoryRouter>
        <RewardsPanel />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'How rewards work' })).toBeInTheDocument()
    expect(screen.getByText('You receive a reward or a code')).toBeInTheDocument()
    expect(screen.getByText('It is added to your account right away')).toBeInTheDocument()
    expect(screen.getByText('Use it')).toBeInTheDocument()

    expect(screen.getByText(/Active until/)).toBeInTheDocument()
    expect(screen.getByText(/3 credits left, expires/)).toBeInTheDocument()
    const useLink = screen.getByRole('link', { name: /Use on an article/ })
    expect(useLink).toHaveAttribute('href', '/articles?access=paid')
    expect(screen.getByRole('link', { name: /Browse paid articles/ })).toHaveAttribute(
      'href',
      '/articles?access=paid',
    )
    // Status chips on the cards and in history.
    expect(screen.getAllByText('Active').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Used up')).toBeInTheDocument()

    // Dismissible banner for the new reward.
    const banner = screen.getByText(/New reward added/).closest('.rewards-banner')
    expect(banner).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss reward banner' }))
    expect(screen.queryByText(/New reward added/)).not.toBeInTheDocument()
  })
})
