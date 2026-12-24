import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rewardsApi } from '../features/rewards/rewardsApi'
import type { OwnerReaderRow } from '../features/rewards/rewardsApi'
import { studioApi } from '../features/studio/studioApi'
import StudioRewardsPage from './StudioRewardsPage'

const rows: OwnerReaderRow[] = [
  {
    user_id: 5,
    username: 'amina',
    display_name: 'Amina Wanjiku',
    email: 'amina@example.test',
    rewarded: true,
    last_reward_date: '2026-01-03T10:00:00Z',
    last_reward_kind: 'PASS',
    last_reward_label: '30 membership days',
    days_since_last_reward: 12,
    recent_reward: true,
    is_member: true,
    messages: 14,
    articles_bought: 2,
    total_spent: '1500.00',
    member_since: '2025-11-01T10:00:00Z',
  },
  {
    user_id: 6,
    username: 'brian',
    display_name: 'Brian Otieno',
    email: 'brian@example.test',
    rewarded: false,
    last_reward_date: null,
    last_reward_kind: null,
    last_reward_label: '',
    days_since_last_reward: null,
    recent_reward: false,
    is_member: false,
    messages: 0,
    articles_bought: 0,
    total_spent: '0.00',
    member_since: '2025-12-01T10:00:00Z',
  },
]

function renderPage() {
  return render(
    <MemoryRouter>
      <StudioRewardsPage />
    </MemoryRouter>,
  )
}

function mockBase() {
  vi.spyOn(rewardsApi, 'ownerGiftCodes').mockResolvedValue({ results: [] })
  vi.spyOn(rewardsApi, 'ownerGrants').mockResolvedValue({ results: [] })
  vi.spyOn(rewardsApi, 'ownerReaders').mockResolvedValue({ results: rows, count: rows.length })
  vi.spyOn(studioApi, 'getReaders').mockResolvedValue({
    results: [],
    count: 0,
    next: null,
    previous: null,
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('StudioRewardsPage Readers tab', () => {
  it('shows reader statuses, activity, the 30-day warning and a one-click Reward action', async () => {
    mockBase()
    renderPage()

    const list = await screen.findByRole('list', { name: 'Readers' })
    expect(within(list).getByText('@amina')).toBeInTheDocument()
    expect(within(list).getByText('Rewarded')).toBeInTheDocument()
    expect(within(list).getByText('Not yet rewarded')).toBeInTheDocument()
    expect(within(list).getByText('30 membership days · 3 Jan 2026')).toBeInTheDocument()
    expect(within(list).getByText('Rewarded 12 days ago: reward again?')).toBeInTheDocument()
    expect(within(list).getByText('KES 1,500')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Reward @amina' }))
    expect(screen.getByRole('tab', { name: /Reward a reader/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('Selected readers')).toHaveTextContent('@amina')
    expect(screen.getByText(/Rewarded 12 days ago: reward again\?/)).toBeInTheDocument()
  })

  it('passes the segmented filter and search to the API', async () => {
    mockBase()
    const ownerReaders = vi.spyOn(rewardsApi, 'ownerReaders')
    renderPage()

    await screen.findByRole('list', { name: 'Readers' })
    fireEvent.click(screen.getByRole('button', { name: 'Not yet rewarded' }))
    await waitFor(() =>
      expect(ownerReaders).toHaveBeenCalledWith('not_rewarded', ''),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Members only' }))
    await waitFor(() =>
      expect(ownerReaders).toHaveBeenCalledWith('members_only', ''),
    )
    const search = screen.getByRole('searchbox', { name: 'Search readers' })
    fireEvent.change(search, { target: { value: '@brian' } })
    fireEvent.submit(search.closest('form')!)
    await waitFor(() =>
      expect(ownerReaders).toHaveBeenCalledWith('members_only', '@brian'),
    )
  })

  it('shows a status chip per reward in History', async () => {
    mockBase()
    vi.spyOn(rewardsApi, 'ownerGrants').mockResolvedValue({
      results: [
        {
          id: 1,
          kind: 'CREDITS',
          status: 'ACTIVE',
          credits_granted: 2,
          credits_remaining: 2,
          created_at: '2026-01-10T10:00:00Z',
          user_username: 'amina',
          user_email: 'amina@example.test',
          granted_by: '@owner',
          revoked_at: null,
          note: '',
          reason: 'Helper',
        },
        {
          id: 2,
          kind: 'PASS',
          status: 'EXPIRED',
          pass_days: 7,
          credits_granted: 0,
          credits_remaining: 0,
          created_at: '2025-12-01T10:00:00Z',
          user_username: 'brian',
          user_email: 'brian@example.test',
          granted_by: '@owner',
          revoked_at: null,
          note: '',
          reason: '',
        },
        {
          id: 3,
          kind: 'CREDITS',
          status: 'USED_UP',
          credits_granted: 1,
          credits_remaining: 0,
          created_at: '2025-11-01T10:00:00Z',
          user_username: 'amina',
          user_email: 'amina@example.test',
          granted_by: '@owner',
          revoked_at: null,
          note: '',
          reason: '',
        },
        {
          id: 4,
          kind: 'CREDITS',
          status: 'REVOKED',
          credits_granted: 1,
          credits_remaining: 0,
          created_at: '2025-10-01T10:00:00Z',
          user_username: 'brian',
          user_email: 'brian@example.test',
          granted_by: '@owner',
          revoked_at: '2025-10-02T10:00:00Z',
          note: '',
          reason: '',
        },
      ],
    })
    renderPage()

    await screen.findByRole('list', { name: 'Readers' })
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(await screen.findByText('Active')).toBeInTheDocument()
    expect(screen.getByText('Expired')).toBeInTheDocument()
    expect(screen.getByText('Used up')).toBeInTheDocument()
    expect(screen.getByText('Revoked')).toBeInTheDocument()
  })
})
