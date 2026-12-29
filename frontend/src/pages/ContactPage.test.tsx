import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { postJson } from '../features/auth/apiClient'
import ContactPage from './ContactPage'

vi.mock('../hooks/usePageMeta', () => ({ usePageMeta: vi.fn() }))
vi.mock('../features/site/SiteSettingsContext', () => ({
  useSiteSettings: () => ({ turnstileSiteKey: '' }),
}))
vi.mock('../features/auth/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/auth/apiClient')>()
  return { ...actual, postJson: vi.fn() }
})

describe('ContactPage', () => {
  beforeEach(() => {
    vi.mocked(postJson).mockReset()
  })

  it('validates fields and sends the message with the honeypot value', async () => {
    vi.mocked(postJson).mockResolvedValue({ detail: 'Your message has been sent.' })
    const { container } = render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /send message/i }))
    expect(screen.getByText('Enter your name.')).toBeInTheDocument()
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your message.')).toBeInTheDocument()
    expect(postJson).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Amina' } })
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'amina@example.com' } })
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: 'Hello there' } })
    const honeypot = container.querySelector('.contact-honeypot input') as HTMLInputElement
    expect(honeypot.tabIndex).toBe(-1)
    fireEvent.click(screen.getByRole('button', { name: /send message/i }))
    await waitFor(() => expect(postJson).toHaveBeenCalledOnce())
    expect(postJson).toHaveBeenCalledWith(
      '/contact/',
      expect.objectContaining({
        name: 'Amina',
        email: 'amina@example.com',
        message: 'Hello there',
        website: '',
      }),
    )
    expect(await screen.findByText(/your message has been sent/i)).toBeInTheDocument()
  })

  it('shows a friendly message when the server rejects the email', async () => {
    const { ApiError } = await import('../features/auth/apiClient')
    vi.mocked(postJson).mockRejectedValue(
      new ApiError('Invalid email.', 400, { email: 'Enter a valid email address.' }),
    )
    render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Amina' } })
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'amina@example.com' } })
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: /send message/i }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
  })
})
