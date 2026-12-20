import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import StudioNewsletterPage from './StudioNewsletterPage'

describe('StudioNewsletterPage', () => {
  it('offers only the subscribers CSV download and no sending controls', () => {
    render(
      <MemoryRouter>
        <StudioNewsletterPage />
      </MemoryRouter>,
    )

    const link = screen.getByRole('link', { name: 'Download subscribers as CSV' })
    expect(link).toHaveAttribute('href', '/api/v1/studio/newsletter/subscribers/export/')
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/new draft/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/campaign/i)).not.toBeInTheDocument()
  })
})
