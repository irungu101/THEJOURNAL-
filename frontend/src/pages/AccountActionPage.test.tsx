import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AccountActionPage from './AccountActionPage'

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

function CurrentHash() {
  return <output data-testid="current-hash">{useLocation().hash}</output>
}

function renderAction(path: string, action: 'setup' | 'reset') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          element={(
            <>
              <AccountActionPage action={action} />
              <CurrentHash />
            </>
          )}
          path={action === 'setup' ? '/setup-account' : '/reset-password'}
        />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AccountActionPage', () => {
  it('redeems a manager invitation with its fragment token', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf/')) {
        return jsonResponse(200, { csrf_token: 'csrf-token' })
      }
      return jsonResponse(200, { detail: 'Your manager account is ready.' })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderAction('/setup-account#purpose=manager&token=invite-secret', 'setup')

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'Cedar!voyage-6138-MOON' },
    })
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'Cedar!voyage-6138-MOON' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))

    await screen.findByText('Your manager account is ready.')
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/auth/manager-invitations/redeem/',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            token: 'invite-secret',
            password: 'Cedar!voyage-6138-MOON',
            password_confirmation: 'Cedar!voyage-6138-MOON',
          }),
        }),
      )
    })
    await waitFor(() => {
      expect(screen.getByTestId('current-hash')).toHaveTextContent('')
    })
  })

  it('does not submit a reset without the email link token', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderAction('/reset-password', 'reset')

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'Quartz!velvet-7429-ORBIT' },
    })
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'Quartz!velvet-7429-ORBIT' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('This link is missing its security token.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('submits a password reset token without placing it in the request URL', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf/')) {
        return jsonResponse(200, { csrf_token: 'csrf-token' })
      }
      return jsonResponse(200, { detail: 'Your password has been updated.' })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderAction('/reset-password#token=reset-secret', 'reset')

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'Quartz!velvet-7429-ORBIT' },
    })
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'Quartz!velvet-7429-ORBIT' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))

    await screen.findByText('Your password has been updated.')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/password-reset/confirm/',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          token: 'reset-secret',
          password: 'Quartz!velvet-7429-ORBIT',
          password_confirmation: 'Quartz!velvet-7429-ORBIT',
        }),
      }),
    )
    await waitFor(() => {
      expect(screen.getByTestId('current-hash')).toHaveTextContent('')
    })
  })
})
