import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { organiseApi } from '../features/studio/organiseApi'
import StudioNewsletterPage from './StudioNewsletterPage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('StudioNewsletterPage', () => {
  it('lists subscribers with search, status and remove, plus the CSV download and no sending controls', async () => {
    const listSpy = vi.spyOn(organiseApi, 'listSubscribers').mockResolvedValue({
      count: 2,
      results: [
        {
          id: 1,
          email: 'confirmed@example.test',
          status: 'ACTIVE',
          status_label: 'Confirmed',
          joined_at: '2026-12-01T10:00:00Z',
          confirmed_at: '2026-12-01T10:05:00Z',
        },
        {
          id: 2,
          email: 'pending@example.test',
          status: 'PENDING',
          status_label: 'Pending',
          joined_at: '2026-12-02T10:00:00Z',
          confirmed_at: null,
        },
      ],
    })
    const removeSpy = vi.spyOn(organiseApi, 'removeSubscriber').mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(
      <MemoryRouter>
        <StudioNewsletterPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('confirmed@example.test')).toBeInTheDocument()
    expect(screen.getByText('pending@example.test')).toBeInTheDocument()
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0)

    const link = screen.getByRole('link', { name: 'Download subscribers as CSV' })
    expect(link).toHaveAttribute('href', '/api/v1/studio/newsletter/subscribers/export/')
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/new draft/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/campaign/i)).not.toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'confirmed')
    await waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith({ search: undefined, status: 'confirmed' }),
    )

    await userEvent.click(screen.getAllByRole('button', { name: /Remove/ })[0])
    await waitFor(() => expect(removeSpy).toHaveBeenCalledWith(1))
  })
})
