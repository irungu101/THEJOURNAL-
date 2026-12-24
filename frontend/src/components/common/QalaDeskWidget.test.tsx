import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes, Link } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import QalaDeskWidget from './QalaDeskWidget'

const scriptId = 'qaladesk-widget-script'
const widgetIds = [
  'QALADESK-bubble',
  'QALADESK-pulse',
  'QALADESK-pulse2',
  'QALADESK-dot',
  'QALADESK-tip',
  'QALADESK-iframe-container',
]

function PublicLayout() {
  return (
    <>
      <QalaDeskWidget />
      <Link to="/studio">Open Studio</Link>
      <Outlet />
    </>
  )
}

function TestRoutes() {
  return (
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route
            element={<Link to="/articles">Open article</Link>}
            path="/"
          />
          <Route element={<p>Public article</p>} path="/articles" />
        </Route>
        <Route
          element={<Link to="/">Visit publication</Link>}
          path="/studio"
        />
        <Route
          element={<Link to="/articles">Go to public content</Link>}
          path="/account"
        />
      </Routes>
    </MemoryRouter>
  )
}

function addWidgetElements() {
  for (const id of widgetIds) {
    const element = document.createElement('div')
    element.id = id
    if (id === 'QALADESK-bubble') element.style.display = 'flex'
    document.body.appendChild(element)
  }
}

function openPanel() {
  const panel = document.getElementById('QALADESK-iframe-container')!
  panel.classList.add('open')
  return panel
}

afterEach(() => {
  cleanup()
  document.getElementById(scriptId)?.remove()
  for (const id of widgetIds) document.getElementById(id)?.remove()
  document.getElementById('mobile-navigation')?.remove()
  document.body.style.overflow = ''
})

it('shows a close button in the open panel header and closes the panel on click', async () => {
  const user = userEvent.setup()
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()

  const closeButton = await screen.findByRole('button', { name: 'Close chat' })
  expect(closeButton).toBeVisible()
  expect(closeButton.closest('.qaladesk-close-header')).toHaveAttribute(
    'data-sticky',
    'true',
  )
  expect(closeButton.closest('.qaladesk-close-header')).toHaveTextContent(
    'Chat with The Journal',
  )
  expect(screen.queryByText('Chat with us')).toBeNull()
  // Launcher icon matches the real open state.
  expect(document.body).toHaveClass('qaladesk-panel-open')
  const bubble = document.getElementById('QALADESK-bubble')!
  expect(bubble).toHaveAttribute('aria-label', 'Close chat')
  expect(bubble).toHaveAttribute('data-open', 'true')

  await user.click(closeButton)
  await waitFor(() => {
    expect(panel.style.display).toBe('none')
  })
  expect(panel.classList.contains('open')).toBe(false)
  expect(document.getElementById('QALADESK-bubble')).toBeVisible()
  expect(document.body).not.toHaveClass('qaladesk-panel-open')
  expect(document.getElementById('QALADESK-bubble')).toHaveAttribute('aria-label', 'Open chat')
  expect(screen.queryByRole('button', { name: 'Close chat' })).toBeNull()
})

it('expands to a full workspace and minimizes without closing the conversation', async () => {
  const user = userEvent.setup()
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()

  const expandButton = await screen.findByRole('button', { name: 'Expand chat' })
  expect(expandButton).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByText('Editorial support · Online')).toBeVisible()

  await user.click(expandButton)
  expect(document.body).toHaveClass('qaladesk-expanded')
  expect(screen.getByRole('button', { name: 'Minimize chat' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await user.click(screen.getByRole('button', { name: 'Minimize chat' }))
  expect(document.body).not.toHaveClass('qaladesk-expanded')
  expect(panel.classList.contains('open')).toBe(true)
  expect(screen.queryByRole('button', { name: 'Close chat' })).toBeVisible()
})

it('closes the open panel on Escape and never renders a teaser, dot, or halo', async () => {
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()

  const closeButton = await screen.findByRole('button', { name: 'Close chat' })
  expect(closeButton).toBeVisible()

  // Teaser, dot, and pulse elements stay hidden.
  for (const id of ['QALADESK-pulse', 'QALADESK-pulse2', 'QALADESK-dot', 'QALADESK-tip']) {
    expect(document.getElementById(id)).toHaveStyle({ display: 'none' })
  }

  await userEvent.keyboard('{Escape}')
  await waitFor(() => {
    expect(panel.style.display).toBe('none')
  })
  expect(screen.queryByRole('button', { name: 'Close chat' })).toBeNull()
})

describe('QalaDeskWidget', () => {
  it('loads once on public routes and stays hidden in Studio and the mobile menu', async () => {
    const user = userEvent.setup()
    const mobileNavigation = document.createElement('nav')
    mobileNavigation.id = 'mobile-navigation'
    mobileNavigation.dataset.open = 'false'
    document.body.appendChild(mobileNavigation)

    render(<TestRoutes />)
    const script = await waitFor(() => {
      const element = document.getElementById(scriptId)
      expect(element).not.toBeNull()
      return element as HTMLScriptElement
    })
    expect(script.src).toBe('https://www.qaladesk.com/widget.js')
    expect(script.dataset.botId).toBe('e7d09018-6cef-4dd4-96aa-9cada2cbeba4')
    addWidgetElements()

    mobileNavigation.dataset.open = 'true'
    await waitFor(() => {
      expect(document.getElementById('QALADESK-bubble')).toHaveStyle({
        display: 'none',
      })
    })
    mobileNavigation.dataset.open = 'false'
    await waitFor(() => {
      expect(document.getElementById('QALADESK-bubble')).toHaveStyle({
        display: 'none',
      })
    })

    await user.click(screen.getByRole('link', { name: 'Open article' }))
    expect(screen.getByText('Public article')).toBeInTheDocument()
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)

    await user.click(screen.getByRole('link', { name: 'Open Studio' }))
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)
    expect(document.getElementById('QALADESK-bubble')).toHaveStyle({
      display: 'none',
    })

    await user.click(screen.getByRole('link', { name: 'Visit publication' }))
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)
    expect(document.getElementById('QALADESK-bubble')).toHaveStyle({
      display: 'flex',
    })
    await user.click(screen.getByRole('link', { name: 'Open article' }))
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)
  })

  it('does not load the widget on an initial Studio visit', async () => {
    render(
      <MemoryRouter initialEntries={['/studio']}>
        <Routes>
          <Route
            element={<Link to="/">Visit publication</Link>}
            path="/studio"
          />
          <Route
            element={(
              <>
                <QalaDeskWidget />
                <p>Public home</p>
              </>
            )}
            path="/"
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(document.getElementById(scriptId)).toBeNull()
    await userEvent.click(screen.getByRole('link', { name: 'Visit publication' }))
    await waitFor(() => {
      expect(document.getElementById(scriptId)).not.toBeNull()
    })
  })

  it('stays hidden on the Community page so it cannot cover the message composer', () => {
    render(
      <MemoryRouter initialEntries={['/community']}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route element={<p>Community room</p>} path="/community" />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    expect(document.getElementById(scriptId)).toBeNull()
  })

  it('does not load the widget during reader authentication or account workflows', async () => {
    render(
      <MemoryRouter initialEntries={['/account']}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route
              element={(
                <>
                  <p>Reader account</p>
                  <Link to="/articles">Go to public content</Link>
                </>
              )}
              path="/account"
            />
            <Route
              element={<p>Public articles</p>}
              path="/articles"
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    expect(document.getElementById(scriptId)).toBeNull()
    await userEvent.click(screen.getByRole('link', { name: 'Go to public content' }))
    await waitFor(() => {
      expect(document.getElementById(scriptId)).not.toBeNull()
    })
  })
})
