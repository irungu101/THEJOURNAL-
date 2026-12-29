import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthUser } from '../features/auth/authTypes'
import AccountDataRights from '../features/account/AccountDataRights'
import TurnstileField from '../components/ui/TurnstileField'
import { PrivacyPolicyPage } from './LegalPages'
import StudioSecurityLogPage from './StudioSecurityLogPage'

const getJsonMock = vi.fn()

vi.mock('../features/auth/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/auth/apiClient')>()
  return { ...actual, getJson: (...args: unknown[]) => getJsonMock(...args) }
})

const owner = {
  id: 1,
  email: 'owner@example.test',
  displayName: 'Owner',
  username: 'owner',
  role: 'CREATOR',
  createdAt: '2026-01-01T00:00:00Z',
  isPrimaryOwner: true,
  isPlatformOwner: true,
  isPublicationManager: true,
  needsUsernameConfirmation: false,
} as AuthUser

const staff = {
  ...owner,
  id: 2,
  email: 'staff@example.test',
  username: 'staff',
  isPrimaryOwner: false,
  isPlatformOwner: false,
} as AuthUser

function renderSecurity(user: AuthUser) {
  return render(
    <AuthContext.Provider
      value={{
        user,
        isLoading: false,
        authError: null,
        login: vi.fn(),
        register: vi.fn(),
        chooseUsername: vi.fn(),
        logout: vi.fn(),
        retrySession: vi.fn(),
      } as React.ContextType<typeof AuthContext>}
    >
      <StudioSecurityLogPage />
    </AuthContext.Provider>,
  )
}

describe('Part G privacy and protections', () => {
  it('shows the data rights section with an owner review note', () => {
    render(<MemoryRouter><PrivacyPolicyPage /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Your data rights' })).toBeInTheDocument()
    const accountLink = screen.getByRole('link', { name: 'your account' })
    expect(accountLink).toHaveAttribute('href', '/account')
    expect(screen.getByText(/Note for the owner/i)).toHaveTextContent(/Data Protection Act, 2019/i)
  })

  it('offers download and password-confirmed deletion in the account page', () => {
    render(<AccountDataRights />)
    expect(screen.getByRole('button', { name: 'Download my data' })).toBeInTheDocument()
    expect(screen.getByLabelText('Password to confirm deletion')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText(/active passes get no refund/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeInTheDocument()
    expect(screen.getByText(/Active membership passes get no refund/i)).toBeInTheDocument()
  })

  it('renders no Turnstile widget when no site key is configured', () => {
    const { container } = render(<TurnstileField onToken={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the security log to the owner and hides it from staff', async () => {
    getJsonMock.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          created_at: '2026-12-29T08:00:00Z',
          action: 'BAN_ACCOUNT',
          action_label: 'Account suspended',
          actor_username: 'owner',
          target_username: 'readerone',
          reason: 'Spam posts',
        },
      ],
    })
    const { unmount } = renderSecurity(owner)
    expect(await screen.findByText('Spam posts')).toBeInTheDocument()
    expect(screen.getByText('@readerone')).toBeInTheDocument()
    expect(getJsonMock.mock.calls[0][0]).toContain('/studio/security-log/')
    unmount()

    getJsonMock.mockClear()
    renderSecurity(staff)
    expect(screen.getByText('Only the owner can view the security log.')).toBeInTheDocument()
    await waitFor(() => expect(getJsonMock).not.toHaveBeenCalled())
  })
})
