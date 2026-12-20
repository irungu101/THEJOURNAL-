import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FinanceCards, formatWholeKes } from './FinanceDashboardSection'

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
})
