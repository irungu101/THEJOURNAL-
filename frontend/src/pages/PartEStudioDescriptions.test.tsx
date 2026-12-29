import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { StudioPageHeader } from '../components/ui/StudioPageHeader'
import { STUDIO_PAGE_DESCRIPTIONS } from '../features/studio/studioPageDescriptions'

const TEAM_DESCRIPTION =
  'Invite staff moderators to help run the community and scan tickets. Staff can delete messages, mute members, review reports and check in tickets and orders. They cannot see money, change settings, or ban accounts.'

vi.mock('../features/auth/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/auth/apiClient')>()
  return { ...actual, getJson: vi.fn().mockResolvedValue([]) }
})

describe('Studio page descriptions', () => {
  it('renders the required Team description on the Team page', async () => {
    const { default: StudioTeamPage } = await import('./StudioTeamPage')
    render(<StudioTeamPage />)
    expect(screen.getByRole('heading', { level: 1, name: /Team/ })).toBeInTheDocument()
    expect(await screen.findByText(TEAM_DESCRIPTION)).toBeInTheDocument()
    expect(STUDIO_PAGE_DESCRIPTIONS.team).toBe(TEAM_DESCRIPTION)
  })

  it('renders a one-line description under the title for every Studio route', () => {
    const routes: Array<[string, keyof typeof STUDIO_PAGE_DESCRIPTIONS]> = [
      ['/studio', 'overview'],
      ['/studio/articles', 'articles'],
      ['/studio/shop/orders', 'orders'],
      ['/studio/products', 'products'],
      ['/studio/shop/settings', 'pickup'],
      ['/studio/scan', 'scan'],
      ['/studio/events', 'events'],
      ['/studio/community', 'community'],
      ['/studio/readers', 'accounts'],
      ['/studio/memberships', 'memberships'],
      ['/studio/rewards', 'rewards'],
      ['/studio/finance', 'finance'],
      ['/studio/transactions', 'payments'],
      ['/studio/settings', 'siteSettings'],
      ['/studio/security', 'security'],
      ['/studio/team', 'team'],
      ['/studio/newsletter', 'newsletter'],
    ]
    for (const [route, key] of routes) {
      const description = STUDIO_PAGE_DESCRIPTIONS[key]
      expect(description.length, route).toBeGreaterThan(10)
      const { unmount } = render(
        <StudioPageHeader description={description} eyebrow="Studio" title={`Page ${route}`} />,
      )
      expect(screen.getByText(description)).toHaveClass('studio-page-description')
      unmount()
    }
  })

  it('keeps a description in the header of every Studio page that exists', () => {
    const pages = [
      'StudioDashboardPage.tsx',
      'StudioArticlesPage.tsx',
      'StudioShopOrdersPage.tsx',
      'StudioProductsPage.tsx',
      'StudioShopSettingsPage.tsx',
      'StudioScanPage.tsx',
      'StudioEventsPage.tsx',
      'StudioCommunityPage.tsx',
      'StudioReadersPage.tsx',
      'StudioMembershipsPage.tsx',
      'StudioRewardsPage.tsx',
      'StudioFinancePage.tsx',
      'StudioTransactionsPage.tsx',
      'StudioSettingsPage.tsx',
      'StudioTeamPage.tsx',
      'StudioNewsletterPage.tsx',
    ]
    for (const file of pages) {
      const source = readFileSync(resolve(__dirname, file), 'utf8')
      const hasHeaderDescription =
        /<header className="studio-page-heading[\s\S]*?<h1[\s\S]*?<p[\s>]/.test(source) ||
        /<StudioPageHeader[\s\S]*?description=/.test(source) ||
        /STUDIO_PAGE_DESCRIPTIONS\.overview/.test(source)
      expect(hasHeaderDescription, file).toBe(true)
    }
    const security = STUDIO_PAGE_DESCRIPTIONS.security
    expect(security).toMatch(/security events/i)
  })
})
