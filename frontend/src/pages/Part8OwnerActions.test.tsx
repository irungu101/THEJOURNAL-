import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { studioApi } from '../features/studio/studioApi'
import StudioAccountActionsLogPage from './StudioAccountActionsLogPage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 8 owner account actions discoverability', () => {
  it('reader page has owner row menus, quick filters, consequence dialogs and the actions log link', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const page = fs.readFileSync(path.resolve(__dirname, 'StudioReadersPage.tsx'), 'utf8')
    expect(page).toContain('More actions for')
    expect(page).toContain('studio-reader-row-menu')
    expect(page).toContain('Account actions')
    expect(page).toContain('Account actions log')
    expect(page).toContain('They lose access immediately. No refund is implied.')
    expect(page).toContain('Not members')
    expect(page).toContain('Suspended')
    expect(page).toContain('studio-members-quick-view')
    expect(page).toContain('Active pass · Expires')
    expect(page).toContain('Ban account')
    expect(page).toContain('Unban account')
    expect(page).toContain('isOwner && (')
    expect(page).toContain('current_password')
    expect(page).toContain('stays valid for 10 minutes')
    const api = fs.readFileSync(
      path.resolve(__dirname, '../features/studio/studioApi.ts'),
      'utf8',
    )
    expect(api).toContain('/studio/step-up/')
    expect(api).toContain('/studio/account-actions/')
    const settings = fs.readFileSync(path.resolve(__dirname, 'StudioSettingsPage.tsx'), 'utf8')
    expect(settings).toContain('stepUpRequired')
    expect(settings).toContain('current_password')
  })

  it('renders the account actions log for the owner', async () => {
    vi.spyOn(studioApi, 'getAccountActionsLog').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          action: 'BAN_ACCOUNT',
          actionLabel: 'Account suspended',
          actorEmail: 'owner@example.test',
          targetEmail: 'reader@example.test',
          targetId: 4,
          reason: 'Abuse',
          createdAt: '2026-12-26T10:00:00Z',
        },
      ],
    })
    render(
      <MemoryRouter>
        <StudioAccountActionsLogPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Account suspended')).toBeInTheDocument()
    expect(screen.getByText('Target: reader@example.test')).toBeInTheDocument()
    expect(screen.getByText('Reason: Abuse')).toBeInTheDocument()
    expect(screen.getByText(/By owner@example.test/)).toBeInTheDocument()
  })
})
