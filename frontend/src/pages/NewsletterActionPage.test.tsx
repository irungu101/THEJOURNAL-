import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as newsletterApi from '../features/newsletter/newsletterApi'
import NewsletterActionPage from './NewsletterActionPage'

afterEach(() => {
  vi.restoreAllMocks()
})

function renderAction(action: 'confirm' | 'unsubscribe', token = 'secure-token') {
  const path = `/newsletter/${action}`
  return render(
    <MemoryRouter initialEntries={[`${path}${token ? `#token=${token}` : ''}`]}>
      <Routes>
        <Route
          element={<NewsletterActionPage action={action} />}
          path={path}
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('NewsletterActionPage', () => {
  it.each([
    ['confirm', 'Confirm subscription'],
    ['unsubscribe', 'Unsubscribe'],
  ] as const)('submits the single-use token for %s', async (action, buttonName) => {
    const complete = vi.spyOn(newsletterApi, 'completeNewsletterAction')
      .mockResolvedValue({ detail: 'Newsletter preference updated.' })
    renderAction(action)

    fireEvent.click(screen.getByRole('button', { name: buttonName }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Newsletter preference updated.',
    )
    expect(complete).toHaveBeenCalledWith(action, 'secure-token')
  })

  it('explains when a link does not contain its token', () => {
    renderAction('confirm', '')

    expect(screen.getByRole('alert')).toHaveTextContent('missing its security token')
    expect(screen.getByRole('button', { name: 'Confirm subscription' })).toBeDisabled()
  })
})
