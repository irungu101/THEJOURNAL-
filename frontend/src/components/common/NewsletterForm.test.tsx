import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../features/auth/apiClient'
import * as newsletterApi from '../../features/newsletter/newsletterApi'
import NewsletterForm from './NewsletterForm'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('NewsletterForm', () => {
  it('submits the address and explains that confirmation is required', async () => {
    const subscribe = vi.spyOn(newsletterApi, 'subscribeToNewsletter')
      .mockResolvedValue({
        detail: 'If this address can receive newsletter email, confirmation instructions have been sent.',
      })
    render(<NewsletterForm />)

    fireEvent.change(screen.getByLabelText('Your email address'), {
      target: { value: 'reader@example.test' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Subscribe/ }))

    expect(await screen.findByText(/confirmation instructions/)).toBeInTheDocument()
    expect(subscribe).toHaveBeenCalledWith('reader@example.test')
    await waitFor(() => {
      expect(screen.getByLabelText('Your email address')).toHaveValue('')
    })
  })

  it('surfaces a failed confirmation request', async () => {
    vi.spyOn(newsletterApi, 'subscribeToNewsletter').mockRejectedValue(
      new ApiError('Email service unavailable.', 503),
    )
    render(<NewsletterForm />)

    fireEvent.change(screen.getByLabelText('Your email address'), {
      target: { value: 'reader@example.test' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Subscribe/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Email service unavailable.')
  })
})
