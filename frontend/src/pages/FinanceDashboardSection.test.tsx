import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { financeApi } from '../features/studio/financeApi'
import FinanceDashboardSection, { FinanceCards, formatWholeKes } from './FinanceDashboardSection'

vi.mock('../features/studio/financeApi', () => ({
  financeApi: {
    getDashboard: vi.fn(),
    getTransactions: vi.fn(),
  },
}))

describe('FinanceCards', () => {
  it('shows friendly zero values when there is no data', () => {
    render(
      <FinanceCards
        cards={{ today: '0.00', this_week: '0.00', this_month: '0.00', all_time: '0.00', pending: '0.00' }}
      />,
    )
    expect(screen.getByText('Total revenue all time')).toBeInTheDocument()
    expect(screen.getAllByText('KES 0').length).toBeGreaterThanOrEqual(4)
    expect(screen.queryByText(/undefined|null|NaN/)).not.toBeInTheDocument()
  })

  it('shows real data as whole shillings', () => {
    render(
      <FinanceCards
        cards={{ today: '1500.00', this_week: '25000.00', this_month: '120000.00', all_time: '540000.00', pending: '800.00' }}
      />,
    )
    expect(screen.getByText('KES 1,500')).toBeInTheDocument()
    expect(screen.getByText('KES 25,000')).toBeInTheDocument()
    expect(screen.getByText('KES 540,000')).toBeInTheDocument()
    expect(screen.getByText('KES 800')).toBeInTheDocument()
    expect(formatWholeKes('bad-value')).toBe('KES 0')
  })

  it('treats missing cards safely', () => {
    render(<FinanceCards cards={undefined} />)
    expect(screen.getAllByText('KES 0').length).toBeGreaterThanOrEqual(4)
    expect(screen.queryByText(/undefined|null|NaN/)).not.toBeInTheDocument()
  })

  it('renders partial and old-style null finance data without crashing', async () => {
    vi.mocked(financeApi.getDashboard).mockResolvedValue({
      range: { key: '30d', start: '', end: '' },
      range_total: undefined as unknown as string,
      range_refunds: '0.00',
      range_net: '0.00',
      range_pending: '0.00',
      sources: null as unknown as [],
      chart: null as unknown as [],
      top_readers: null as unknown as [],
      top_articles: null as unknown as [],
      top_products: undefined as unknown as [],
      top_events: null as unknown as [],
      cards: undefined as unknown as never,
      operational: {
        orders_awaiting_collection: null as unknown as number,
        payments_needing_attention: null as unknown as number,
        low_stock_products: null as unknown as number,
        upcoming_events: null as unknown as [],
        value_given_away: null as unknown as string,
        has_data: false,
      },
    })
    vi.mocked(financeApi.getTransactions).mockResolvedValue({
      count: 0,
      page: 1,
      page_size: 25,
      has_more: false,
      results: null as unknown as [],
    })
    render(<FinanceDashboardSection />)

    expect(await screen.findByText('No revenue yet.')).toBeInTheDocument()
    expect(screen.getAllByText('KES 0').length).toBeGreaterThanOrEqual(4)
    await waitFor(() => {
      expect(screen.queryByText(/undefined|null|NaN/)).not.toBeInTheDocument()
    })
  })
})
