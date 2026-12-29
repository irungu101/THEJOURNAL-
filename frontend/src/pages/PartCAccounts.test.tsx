import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { studioApi } from '../features/studio/studioApi'
import type { StudioAccount, StudioAccountDetail } from '../features/studio/studioTypes'
import StudioReadersPage from './StudioReadersPage'

const ownerAuth: AuthContextValue = {
  user: {
    id: 1,
    email: 'owner@example.test',
    displayName: 'Owner',
    role: 'ADMIN',
    createdAt: '2025-01-01T00:00:00Z',
    isPlatformOwner: true,
    isPublicationManager: true,
    isPrimaryOwner: true,
  },
  isLoading: false,
  authError: null,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  retrySession: async () => {},
}

const staffAuth: AuthContextValue = {
  ...ownerAuth,
  user: ownerAuth.user
    ? { ...ownerAuth.user, isPlatformOwner: false, isPrimaryOwner: false }
    : null,
}

const account: StudioAccount = {
  id: 8,
  username: 'readerone',
  displayName: 'Reader One',
  email: 'reader@example.test',
  role: 'READER',
  isStaffAccount: false,
  isSelf: false,
  isActive: true,
  isBanned: false,
  bannedAt: null,
  bannedReason: '',
  accountType: 'Member',
  passExpiresAt: '2027-01-20T00:00:00Z',
  articlesBought: 2,
  createdAt: '2025-01-01T00:00:00Z',
  lastLogin: '2026-12-20T09:00:00Z',
}

const detail: StudioAccountDetail = {
  profile: { ...account, ownerNote: 'Met at the reading.', isOwnerAccount: false },
  pass: {
    id: 3,
    planName: 'Monthly pass',
    status: 'ACTIVE',
    isActive: true,
    startedAt: '2026-12-20T00:00:00Z',
    expiresAt: '2027-01-20T00:00:00Z',
    isComplimentary: false,
    pricePaid: '500.00',
  },
  stats: {
    articlesBought: 2,
    totalSpent: '900.00',
    currency: 'KES',
    orders: 1,
    tickets: 3,
  },
  recentAudit: [
    {
      id: 5,
      action: 'FAILED_2FA',
      actionLabel: 'Two-factor verification failed',
      actorEmail: 'owner@example.test',
      actorUsername: 'owner',
      targetEmail: 'reader@example.test',
      targetUsername: 'readerone',
      targetId: 8,
      reason: 'Wrong code',
      createdAt: '2026-12-21T10:00:00Z',
    },
  ],
}

function renderPage(auth: AuthContextValue, entry = '/studio/readers') {
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[entry]}>
        <StudioReadersPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Studio Accounts page', () => {
  it('shows help text, tabs and every account row', async () => {
    vi.spyOn(studioApi, 'getAccounts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [account],
    })
    renderPage(ownerAuth)
    expect(
      screen.getByText('Find a reader, then reward, upgrade, suspend or review their account.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'All accounts' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Activity log' })).toBeInTheDocument()
    expect(await screen.findByText('@readerone')).toBeInTheDocument()
    expect(screen.getByText(/Member until/)).toBeInTheDocument()
    expect(screen.getByText(/Last login/)).toBeInTheDocument()
  })

  it('staff never see the Accounts manager', () => {
    renderPage(staffAuth)
    expect(screen.getByText('Only the owner can manage accounts. Ask the owner for help.'))
      .toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'All accounts' })).toBeNull()
  })

  it('opens the right-side panel with pass, stats, note, audit and grouped actions', async () => {
    vi.spyOn(studioApi, 'getAccounts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [account],
    })
    vi.spyOn(studioApi, 'getAccount').mockResolvedValue(detail)
    renderPage(ownerAuth)
    fireEvent.click(await screen.findByRole('button', { name: 'Manage' }))
    const panel = await screen.findByRole('dialog')
    expect(panel).toHaveTextContent('Monthly pass')
    expect(panel).toHaveTextContent('Paid')
    expect(panel).toHaveTextContent('Articles bought')
    expect(panel).toHaveTextContent('Total spent')
    expect(panel).toHaveTextContent('Orders')
    expect(panel).toHaveTextContent('Tickets')
    expect(panel).toHaveTextContent('Two-factor verification failed')
    expect(panel).toHaveTextContent('Met at the reading.')
    expect(panel).toHaveTextContent('Grant a complimentary pass')
    expect(panel).toHaveTextContent('Extend pass')
    expect(panel).toHaveTextContent('Revoke membership')
    expect(panel).toHaveTextContent('Reward this reader')
    expect(panel).toHaveTextContent('Ban account')
    expect(panel).toHaveTextContent('Open in Payments')
  })

  it('opens the confirmation dialog with reason, consequence and password step-up', async () => {
    vi.spyOn(studioApi, 'getAccounts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [account],
    })
    vi.spyOn(studioApi, 'getAccount').mockResolvedValue(detail)
    renderPage(ownerAuth)
    fireEvent.click(await screen.findByRole('button', { name: 'Manage' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ban account' }))
    const dialogs = await screen.findAllByRole('dialog')
    const confirm = dialogs[dialogs.length - 1]
    expect(confirm).toHaveTextContent('Ban this account?')
    expect(confirm).toHaveTextContent('They lose access immediately.')
    expect(confirm).toHaveTextContent('Reason (optional)')
    expect(confirm).toHaveTextContent('Your password')
  })

  it('renders the activity log table and filters with a non-wrapping Search button', async () => {
    const getLog = vi.spyOn(studioApi, 'getAccountActionsLog').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          action: 'BAN_ACCOUNT',
          actionLabel: 'Account suspended',
          actorEmail: 'owner@example.test',
          actorUsername: 'owner',
          targetEmail: 'reader@example.test',
          targetUsername: 'readerone',
          targetId: 8,
          reason: 'Abuse',
          createdAt: '2026-12-26T10:00:00Z',
        },
      ],
    })
    renderPage(ownerAuth, '/studio/readers?tab=log')
    expect(await screen.findByText('Account suspended')).toBeInTheDocument()
    expect(screen.getByText('@readerone')).toBeInTheDocument()
    expect(screen.getByText('Abuse')).toBeInTheDocument()

    const searchRow = screen.getByRole('searchbox', { name: 'Search the log' })
    fireEvent.change(searchRow, { target: { value: 'readerone' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => {
      expect(getLog).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'readerone', page: 1 }),
      )
    })
    fireEvent.change(screen.getByLabelText('Action'), {
      target: { value: 'BAN_ACCOUNT' },
    })
    fireEvent.change(screen.getByLabelText('From date'), {
      target: { value: '2026-12-01' },
    })
    await waitFor(() => {
      expect(getLog).toHaveBeenLastCalledWith(
        expect.objectContaining({
          action: 'BAN_ACCOUNT',
          dateFrom: '2026-12-01',
        }),
      )
    })
  })

  it('keeps the Search button on one row and never wrapping', () => {
    const css = readFileSync(resolve(__dirname, './StudioAccounts.css'), 'utf8')
    const block = css.slice(
      css.indexOf('.studio-account-search-row .studio-search-button {'),
      css.indexOf('}', css.indexOf('.studio-account-search-row .studio-search-button {')),
    )
    expect(block).toContain('white-space: nowrap')
    expect(block).toContain('min-width')
    expect(css).toContain('.studio-account-search-row {')
    const page = readFileSync(resolve(__dirname, './StudioReadersPage.tsx'), 'utf8')
    expect(page).toContain('studio-search-button')
    expect(page).toContain('<Button className="studio-search-button" type="submit"')
    expect(page).not.toContain('Searc h')
  })

  it('uses the Accounts menu label and keeps old URLs alive', () => {
    const layout = readFileSync(resolve(__dirname, '../layouts/StudioLayout.tsx'), 'utf8')
    expect(layout).toContain("label: 'Accounts'")
    expect(layout).toContain("path: '/studio/readers'")
    expect(layout).toContain('ownerOnly: true')
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')
    expect(app).toContain('path="account-actions"')
  })
})
