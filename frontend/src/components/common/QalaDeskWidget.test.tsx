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
      <Link to="/articles">Open article</Link>
      <Outlet />
    </>
  )
}

function TestRoutes() {
  return (
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route element={<p>Public home</p>} path="/" />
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
  const bubble = document.getElementById('QALADESK-bubble')!
  const container = document.getElementById('QALADESK-iframe-container')!
  // Vendor behaviour: clicking the bubble toggles the panel's open class.
  bubble.addEventListener('click', () => container.classList.toggle('open'))
  const iframe = document.createElement('iframe')
  iframe.id = 'QALADESK-iframe'
  iframe.src = 'https://www.qaladesk.com/widget/test'
  container.appendChild(iframe)
}

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: height,
  })
}

function mockPanelGeometry(panel: HTMLElement, width: number, height: number) {
  panel.getBoundingClientRect = () => {
    const mobile = width < 640
    const w = mobile ? width : Math.min(380, width - 24)
    const h = mobile ? height : Math.min(640, height - 24)
    const right = mobile ? 0 : 12
    const bottom = mobile ? 0 : 12
    const left = width - w - right
    const top = height - h - bottom
    return {
      x: left,
      y: top,
      left,
      top,
      right: width - right,
      bottom: height - bottom,
      width: w,
      height: h,
      toJSON: () => ({}),
    } as DOMRect
  }
}

function openPanel() {
  const panel = document.getElementById('QALADESK-iframe-container')!
  panel.classList.add('open')
  return panel
}

function vendorStyleSnapshot() {
  return widgetIds.map((id) =>
    document.getElementById(id)?.getAttribute('style') ?? null,
  )
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  document.getElementById(scriptId)?.remove()
  for (const id of widgetIds) document.getElementById(id)?.remove()
  document.getElementById('mobile-navigation')?.remove()
  document.body.style.overflow = ''
  document.body.classList.remove('qaladesk-panel-open')
  document.body.classList.remove('qaladesk-widget-hidden')
  setViewport(1024, 768)
})

it('shows our own "Chat with The Journal" top bar with a 44px close button and closes the panel', async () => {
  setViewport(1280, 800)
  const user = userEvent.setup()
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()
  mockPanelGeometry(panel, 1280, 800)
  document.body.style.overflow = 'auto'

  expect(await screen.findByText('Chat with The Journal')).toBeInTheDocument()
  expect(document.querySelector('.qaladesk-close-header')).not.toBeNull()
  const closeButton = await screen.findByRole('button', { name: 'Close chat' })
  expect(closeButton).toBeVisible()
  expect(closeButton).toHaveClass('qaladesk-close-button')
  expect(document.body).toHaveClass('qaladesk-panel-open')
  const bubble = document.getElementById('QALADESK-bubble')!
  expect(bubble).toHaveAttribute('aria-label', 'Close chat')
  expect(bubble).toHaveAttribute('data-open', 'true')
  const wrapper = document.querySelector('.qaladesk-wrapper')!
  expect(wrapper).toHaveAttribute('data-open', 'true')
  expect(document.body.style.overflow).toBe('hidden')
  await waitFor(() => expect(closeButton).toHaveFocus())

  await user.click(closeButton)
  await waitFor(() => {
    expect(wrapper).toHaveAttribute('data-open', 'false')
  })
  expect(panel.classList.contains('open')).toBe(false)
  expect(document.body).not.toHaveClass('qaladesk-panel-open')
  expect(document.body.style.overflow).toBe('auto')
  expect(document.getElementById('QALADESK-bubble')).toHaveAttribute(
    'aria-label',
    'Open chat',
  )
  expect(screen.queryByRole('button', { name: 'Close chat' })).toBeNull()
})

it('opens and closes 10 times in a loop without touching vendor inline styles', async () => {
  vi.useFakeTimers()
  setViewport(1280, 800)
  render(<TestRoutes />)
  act(() => {
    vi.advanceTimersByTime(10)
  })
  addWidgetElements()
  const panel = document.getElementById('QALADESK-iframe-container')!
  mockPanelGeometry(panel, 1280, 800)
  document.body.style.overflow = 'auto'
  const before = vendorStyleSnapshot()
  const wrapper = document.querySelector('.qaladesk-wrapper')!
  const bubble = document.getElementById('QALADESK-bubble')!

  for (let cycle = 0; cycle < 10; cycle += 1) {
    await act(async () => {
      bubble.click()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(120)
    })
    expect(wrapper).toHaveAttribute('data-open', 'true')
    expect(document.body).toHaveClass('qaladesk-panel-open')
    expect(document.body.style.overflow).toBe('hidden')
    expect(vendorStyleSnapshot()).toEqual(before)

    await act(async () => {
      const close = screen.getByRole('button', { name: 'Close chat' })
      fireEvent.click(close)
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(120)
    })
    expect(wrapper).toHaveAttribute('data-open', 'false')
    expect(document.body).not.toHaveClass('qaladesk-panel-open')
    expect(document.body.style.overflow).toBe('auto')
    expect(wrapper.getAttribute('style') ?? '').not.toContain('--qaladesk')
    expect(vendorStyleSnapshot()).toEqual(before)
    expect(screen.queryByRole('button', { name: 'Close chat' })).toBeNull()
  }
})

it('closes the open panel on Escape and returns focus to the launcher', async () => {
  setViewport(1280, 800)
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()
  mockPanelGeometry(panel, 1280, 800)
  await screen.findByRole('button', { name: 'Close chat' })

  await userEvent.keyboard('{Escape}')
  await waitFor(() => {
    expect(panel.classList.contains('open')).toBe(false)
  })
  expect(screen.queryByRole('button', { name: 'Close chat' })).toBeNull()
  expect(document.body.style.overflow).toBe('')
  await waitFor(() => {
    expect(document.getElementById('QALADESK-bubble')).toHaveFocus()
  })
})

it('closes the panel and unlocks the body when the route changes', async () => {
  setViewport(1280, 800)
  const user = userEvent.setup()
  render(<TestRoutes />)
  await waitFor(() => {
    expect(document.getElementById(scriptId)).not.toBeNull()
  })
  addWidgetElements()
  const panel = openPanel()
  mockPanelGeometry(panel, 1280, 800)
  document.body.style.overflow = 'auto'
  const wrapper = document.querySelector('.qaladesk-wrapper')!

  expect(await screen.findByRole('button', { name: 'Close chat' })).toBeVisible()
  expect(wrapper).toHaveAttribute('data-open', 'true')
  expect(document.body.style.overflow).toBe('hidden')

  await user.click(screen.getByRole('link', { name: 'Open article' }))
  expect(screen.getByText('Public article')).toBeInTheDocument()
  await waitFor(() => {
    expect(wrapper).toHaveAttribute('data-open', 'false')
  })
  expect(document.body.style.overflow).toBe('auto')
  expect(document.body).not.toHaveClass('qaladesk-panel-open')
})

it('shows the fallback card when the widget area stays empty, and Retry remounts the iframe', async () => {
  vi.useFakeTimers()
  setViewport(1280, 800)
  render(<TestRoutes />)
  act(() => {
    vi.advanceTimersByTime(10)
  })
  addWidgetElements()
  const panel = openPanel()
  mockPanelGeometry(panel, 1280, 800)
  await act(async () => {
    await Promise.resolve()
  })
  const iframe = document.getElementById('QALADESK-iframe')!
  let iframeEmpty = true
  iframe.getBoundingClientRect = () =>
    (iframeEmpty
      ? {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          toJSON: () => ({}),
        }
      : {
          x: 12,
          y: 100,
          left: 12,
          top: 100,
          right: 392,
          bottom: 700,
          width: 380,
          height: 600,
          toJSON: () => ({}),
        }) as DOMRect
  panel.getBoundingClientRect = () => {
    const w = 380
    const h = 640
    const left = 1280 - w - 12
    const top = 800 - h - 12
    return {
      x: left,
      y: top,
      left,
      top,
      right: 1280 - 12,
      bottom: 800 - 12,
      width: w,
      height: h,
      toJSON: () => ({}),
    } as DOMRect
  }

  await act(async () => {
    vi.advanceTimersByTime(100)
  })
  expect(screen.queryByText('Chat is taking a moment to load')).toBeNull()

  await act(async () => {
    vi.advanceTimersByTime(4100)
  })
  expect(
    screen.queryByText('Chat is taking a moment to load'),
  ).toBeInTheDocument()

  const retry = screen.getByRole('button', { name: 'Retry' })
  iframeEmpty = false
  await act(async () => {
    fireEvent.click(retry)
    vi.advanceTimersByTime(150)
  })
  expect(screen.queryByText('Chat is taking a moment to load')).toBeNull()
  expect(iframe.isConnected).toBe(false)
  const replacement = document.getElementById('QALADESK-iframe')
  expect(replacement).not.toBeNull()
  expect(replacement).not.toBe(iframe)
  expect(replacement).toHaveAttribute('src', 'https://www.qaladesk.com/widget/test')
  expect(panel.querySelector('#QALADESK-iframe')).not.toBeNull()
})

it('shows the fallback card when the panel geometry is outside the viewport', async () => {
  vi.useFakeTimers()
  setViewport(1280, 800)
  render(<TestRoutes />)
  act(() => {
    vi.advanceTimersByTime(10)
  })
  addWidgetElements()
  const panel = openPanel()
  // Default jsdom rect is 0x0, so the open safety net must show the fallback.
  await act(async () => {
    await Promise.resolve()
  })
  await act(async () => {
    vi.advanceTimersByTime(150)
  })
  await act(async () => {
    vi.advanceTimersByTime(150)
  })
  expect(
    screen.queryByText('Chat is taking a moment to load'),
  ).toBeInTheDocument()
  expect(panel.getAttribute('style') ?? '').not.toContain('--qaladesk')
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
  const link = await screen.findByRole(
    'link',
    { name: 'Send us an email instead' },
    { timeout: 3000 },
  )
  expect(link).toHaveAttribute('href', 'mailto:hello@example.test')
})

describe('chat panel styles', () => {
  it('uses CSS-only deterministic sizing with a light surface', () => {
    expect(indexCss).toMatch(
      /html body\.qaladesk-panel-open #QALADESK-iframe-container \{[^}]*width:\s*min\(380px, calc\(100vw - 24px\)\)/,
    )
    expect(indexCss).toMatch(
      /html body\.qaladesk-panel-open #QALADESK-iframe-container \{[^}]*height:\s*min\(640px, calc\(100dvh - 24px\)\)/,
    )
    expect(indexCss).toMatch(
      /html body\.qaladesk-panel-open #QALADESK-iframe-container \{[^}]*background:\s*#ffffff/,
    )
    expect(indexCss).toMatch(
      /html body\.qaladesk-panel-open #QALADESK-iframe-container \{[^}]*color-scheme:\s*light/,
    )
    expect(indexCss).toMatch(/\.qaladesk-wrapper \{[^}]*display:\s*flex/)
    expect(indexCss).toMatch(/\.qaladesk-wrapper \{[\s\S]*?width:\s*min\(380px, calc\(100vw - 24px\)\)/)
    expect(indexCss).toMatch(/\.qaladesk-wrapper \{[\s\S]*?height:\s*min\(640px, calc\(100dvh - 24px\)\)/)
    expect(indexCss).toMatch(
      /@media \(max-width: 639px\)[\s\S]*?html body\.qaladesk-panel-open #QALADESK-iframe-container \{[^}]*width:\s*100vw/,
    )
    expect(indexCss).toMatch(
      /@media \(max-width: 639px\)[\s\S]*?html body\.qaladesk-panel-open #QALADESK-iframe-container \{[^}]*height:\s*100dvh/,
    )
  })

  it('hides vendor teaser elements and the launcher label without hiding the panel', () => {
    expect(indexCss).toMatch(
      /html body #QALADESK-pulse,\s*html body #QALADESK-pulse2,\s*html body #QALADESK-dot,\s*html body #QALADESK-tip \{[^}]*display:\s*none/,
    )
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

  it('never writes inline styles on vendor elements from the component', () => {
    const source = readFileSync(resolve(__dirname, './QalaDeskWidget.tsx'), 'utf8')
    expect(source).not.toMatch(/element\.style\.setProperty/)
    expect(source).not.toMatch(/panel\.style\.\w+\s*=/)
    expect(source).not.toMatch(/bubble\.style\.\w+\s*=/)
    expect(source).not.toMatch(/iframe\.style\.\w+\s*=/)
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
      expect(document.body).toHaveClass('qaladesk-widget-hidden')
    })
    mobileNavigation.dataset.open = 'false'
    await waitFor(() => {
      expect(document.body).not.toHaveClass('qaladesk-widget-hidden')
    })

    await user.click(screen.getByRole('link', { name: 'Open article' }))
    expect(screen.getByText('Public article')).toBeInTheDocument()
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)

    await user.click(screen.getByRole('link', { name: 'Open Studio' }))
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)
    expect(document.body).toHaveClass('qaladesk-widget-hidden')

    await user.click(screen.getByRole('link', { name: 'Visit publication' }))
    expect(document.querySelectorAll(`#${scriptId}`)).toHaveLength(1)
    await waitFor(() => {
      expect(document.body).not.toHaveClass('qaladesk-widget-hidden')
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
            element={
              <>
                <QalaDeskWidget />
                <p>Public home</p>
              </>
            }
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

  it('stays hidden on the Community page so it cannot cover the message composer', async () => {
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
              element={
                <>
                  <p>Reader account</p>
                  <Link to="/articles">Go to public content</Link>
                </>
              }
              path="/account"
            />
            <Route element={<p>Public articles</p>} path="/articles" />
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
