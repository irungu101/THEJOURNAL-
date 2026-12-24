import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter, Outlet, Route, Routes, Link } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import QalaDeskWidget from './QalaDeskWidget'

const scriptId = 'qaladesk-widget-script'
const indexCss = readFileSync(resolve(__dirname, '../../index.css'), 'utf8')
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
  const container = document.getElementById('QALADESK-iframe-container')!
  const iframe = document.createElement('iframe')
  iframe.id = 'QALADESK-iframe'
  iframe.src = 'https://www.qaladesk.com/widget/test'
  container.appendChild(iframe)
}

function openPanel() {
  const panel = document.getElementById('QALADESK-iframe-container')!
  panel.classList.add('open')
  return panel
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  document.getElementById(scriptId)?.remove()
  for (const id of widgetIds) document.getElementById(id)?.remove()
  document.getElementById('mobile-navigation')?.remove()
  document.body.style.overflow = ''
  document.body.classList.remove('qaladesk-panel-open')
})

it('shows our own "Chat with The Journal" top bar with a 44px close button and closes the panel', async () => {
  const user = userEvent.setup()
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()

  expect(await screen.findByText('Chat with The Journal')).toBeInTheDocument()
  expect(document.querySelector('.qaladesk-close-header')).not.toBeNull()
  const closeButton = await screen.findByRole('button', { name: 'Close chat' })
  expect(closeButton).toBeVisible()
  expect(closeButton).toHaveClass('qaladesk-close-button')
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

it('closes the open panel on Escape and never renders a teaser, dot, or halo', async () => {
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()

  await screen.findByRole('button', { name: 'Close chat' })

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

it('shows the fallback card when the widget area stays empty, and Retry remounts the iframe', async () => {
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  openPanel()
  await screen.findByRole('button', { name: 'Close chat' })

  const panel = document.getElementById('QALADESK-iframe-container')!
  const oldIframe = document.getElementById('QALADESK-iframe')!
  expect(screen.queryByText('Chat is taking a moment to load')).toBeNull()

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 4100))
  })

  expect(await screen.findByText('Chat is taking a moment to load')).toBeInTheDocument()
  const retry = screen.getByRole('button', { name: 'Retry' })

  fireEvent.click(retry)

  await waitFor(() => {
    expect(screen.queryByText('Chat is taking a moment to load')).toBeNull()
  })
  expect(oldIframe.isConnected).toBe(false)
  const replacement = document.getElementById('QALADESK-iframe')
  expect(replacement).not.toBeNull()
  expect(replacement).not.toBe(oldIframe)
  expect(replacement).toHaveAttribute('src', 'https://www.qaladesk.com/widget/test')
  expect(panel.querySelector('#QALADESK-iframe')).not.toBeNull()
})

it('shows the contact email link in the fallback only when a public email exists', async () => {
  render(
    <MemoryRouter>
      <QalaDeskWidget contactEmail="hello@example.test" />
    </MemoryRouter>,
  )
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  openPanel()
  await screen.findByRole('button', { name: 'Close chat' })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 4100))
  })
  const link = await screen.findByRole('link', { name: 'Send us an email instead' })
  expect(link).toHaveAttribute('href', 'mailto:hello@example.test')
})

describe('chat panel styles', () => {
  it('gives the panel a non-transparent background, a min-height and a light colour scheme', () => {
    const panelRule = indexCss.match(/html body #QALADESK-iframe-container \{([^}]*)\}/)
    expect(panelRule?.[1]).toMatch(/background:\s*#ffffff/)
    expect(panelRule?.[1]).toMatch(/color-scheme:\s*light/)
    expect(indexCss).toMatch(/min-height:\s*420px/)
    expect(indexCss).toMatch(/height:\s*100dvh/)
    expect(indexCss).toMatch(/html body #QALADESK-iframe-container iframe \{[^}]*height:\s*100%/)
  })

  it('never hides the panel or iframe when the launcher label is hidden', () => {
    const labelRules = indexCss.match(
      /[^{}]*qaladesk-label[^{}]*\{[^}]*display:\s*none[^}]*\}/g,
    )
    expect(labelRules && labelRules.length).toBeGreaterThan(0)
    for (const rule of labelRules ?? []) {
      expect(rule).not.toContain('QALADESK-iframe-container')
      expect(rule).not.toContain('QALADESK-iframe')
    }
  })

  it('uses a 44px close button and respects reduced motion', () => {
    expect(indexCss).toMatch(/\.qaladesk-close-button \{[^}]*width:\s*44px/)
    expect(indexCss).toMatch(/\.qaladesk-close-button \{[^}]*height:\s*44px/)
    expect(indexCss).toMatch(/prefers-reduced-motion/)
  })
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
