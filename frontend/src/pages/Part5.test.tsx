import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import StudioRewardsPage from './StudioRewardsPage'
import { rewardsApi } from '../features/rewards/rewardsApi'
import { studioApi } from '../features/studio/studioApi'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Studio success notice', () => {
  it('scrolls to the top, moves focus and dismisses after about 8 seconds', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    const onDismiss = vi.fn()
    render(
      <MemoryRouter>
        <StudioSuccessNotice
          notice={{ message: 'Product published.', actions: [{ label: 'Add another', to: '/studio/products/new' }] }}
          onDismiss={onDismiss}
        />
      </MemoryRouter>,
    )
    const banner = screen.getByRole('status')
    expect(banner).toHaveTextContent('Product published.')
    expect(screen.getByRole('link', { name: 'Add another' })).toHaveAttribute('href', '/studio/products/new')
    await waitFor(() => expect(document.activeElement).toBe(banner))
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    const dismissCall = timeoutSpy.mock.calls.find((call) => call[1] === 8000)
    expect(dismissCall).toBeTruthy()
    act(() => {
      ;(dismissCall![0] as () => void)()
    })
    expect(onDismiss).toHaveBeenCalled()
  })
})

describe('Rewards page layout', () => {
  beforeEach(() => {
    vi.spyOn(rewardsApi, 'ownerGiftCodes').mockResolvedValue({ results: [] })
    vi.spyOn(rewardsApi, 'ownerGrants').mockResolvedValue({ results: [] })
    vi.spyOn(rewardsApi, 'ownerReaders').mockResolvedValue({ results: [], count: 0 })
    vi.spyOn(studioApi, 'getReaders').mockResolvedValue({
      results: [],
      count: 0,
      next: null,
      previous: null,
    })
  })

  it('renders the two-column grid, segmented tabs and compact reward choices', async () => {
    render(
      <MemoryRouter>
        <StudioRewardsPage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('tab', { name: /Readers/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tablist', { name: 'Rewards sections' })).toBeInTheDocument()
    const grid = document.querySelector('.studio-rewards-grid')
    expect(grid).not.toBeNull()
    expect(grid?.className).not.toMatch(/table|overflow-x/)
    fireEvent.click(screen.getByRole('tab', { name: /Reward a reader/i }))
    expect(document.querySelector('.studio-rewards-kind-cards')).not.toBeNull()
    expect(document.querySelectorAll('.studio-rewards-kind-cards .studio-form-radio-card')).toHaveLength(2)
    expect(document.querySelector('table')).toBeNull()
    expect(screen.getByLabelText('Note for the reader')).toBeInTheDocument()
  })

  it('shows the success banner and moves focus after giving a reward', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    vi.spyOn(studioApi, 'getReaders').mockResolvedValue({
      results: [
        {
          id: 9,
          email: 'amina@example.test',
          displayName: 'Amina Njeri',
          username: 'amina',
          createdAt: '2026-01-01T00:00:00Z',
          isActive: true,
          ownerNote: '',
          accountType: 'Reader',
          passExpiresAt: null,
          articlesBought: 0,
        },
      ],
      count: 1,
      next: null,
      previous: null,
    })
    const grantReward = vi.spyOn(rewardsApi, 'grantReward').mockResolvedValue({
      results: [{ username: 'amina', status: 'granted' }],
    })
    render(
      <MemoryRouter>
        <StudioRewardsPage />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('tab', { name: /Reward a reader/i }))
    fireEvent.change(screen.getByLabelText('Find a reader'), { target: { value: 'amina' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Give reward' }))
    const banner = await screen.findByRole('status')
    expect(banner).toHaveTextContent('Reward given to @amina. It is already active and they were notified.')
    expect(grantReward).toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement).toBe(banner))
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    expect(screen.getByRole('button', { name: 'View history' })).toBeInTheDocument()
  })
})
