import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { rewardsApi } from './rewardsApi'
import { RedeemCodeBox } from './RewardsPanel'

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
