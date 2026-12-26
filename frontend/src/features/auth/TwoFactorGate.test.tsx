import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from './auth-context'
import type { AuthContextValue, ReaderProfile } from './authTypes'
import TwoFactorGate from './TwoFactorGate'

const apiMocks = vi.hoisted(() => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

vi.mock('./apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apiClient')>()
  return {
    ...actual,
    getJson: (...args: unknown[]) => apiMocks.getJson(...args),
    postJson: (...args: unknown[]) => apiMocks.postJson(...args),
  }
})

const owner: ReaderProfile = {
  id: 1,
  email: 'owner@example.test',
  displayName: 'Owner',
  username: 'owner',
  role: 'CREATOR',
  createdAt: '2026-01-01T00:00:00Z',
  isPlatformOwner: true,
  isPublicationManager: true,
  isPrimaryOwner: true,
}

function authValue(user: ReaderProfile | null): AuthContextValue {
  return {
    user,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
  }
}

function renderGate() {
  return render(
    <AuthContext.Provider value={authValue(owner)}>
      <TwoFactorGate>
        <p>Protected studio content</p>
      </TwoFactorGate>
    </AuthContext.Provider>,
  )
}

describe('TwoFactorGate', () => {
  beforeEach(() => {
    apiMocks.getJson.mockReset()
    apiMocks.postJson.mockReset()
  })

  it('shows the 6-digit code screen and unlocks after verification', async () => {
    apiMocks.getJson.mockResolvedValue({
      enabled: true,
      required: true,
      verified: false,
      setup_required: false,
      recovery_codes_remaining: 10,
    })
    apiMocks.postJson.mockResolvedValue({ verified: true })
    renderGate()
    expect(
      await screen.findByRole('heading', { name: 'Enter your 6-digit code' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Protected studio content')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('6-digit code'), {
      target: { value: '123456' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => {
      expect(screen.getByText('Protected studio content')).toBeInTheDocument()
    })
    expect(apiMocks.postJson).toHaveBeenCalledWith('/auth/2fa/verify/', {
      code: '123456',
    })
  })

  it('shows an error when the code is rejected', async () => {
    apiMocks.getJson.mockResolvedValue({
      enabled: true,
      required: true,
      verified: false,
      setup_required: false,
      recovery_codes_remaining: 10,
    })
    apiMocks.postJson.mockRejectedValue(new Error('bad code'))
    renderGate()
    await screen.findByRole('heading', { name: 'Enter your 6-digit code' })
    fireEvent.change(screen.getByLabelText('6-digit code'), {
      target: { value: '000000' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That code could not be checked',
    )
  })

  it('does not block readers without two-factor requirements', async () => {
    apiMocks.getJson.mockResolvedValue({
      enabled: false,
      required: false,
      verified: true,
      setup_required: false,
      recovery_codes_remaining: 0,
    })
    renderGate()
    expect(screen.getByText('Protected studio content')).toBeInTheDocument()
  })
})
