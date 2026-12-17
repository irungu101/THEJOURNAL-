import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RouteScrollManager from './RouteScrollManager'

let scrollLeft = 0
let scrollTop = 0
let originalScrollX: PropertyDescriptor | undefined
let originalScrollY: PropertyDescriptor | undefined
let originalScrollTo: PropertyDescriptor | undefined
let originalScrollIntoView: PropertyDescriptor | undefined
let scrollToMock: ReturnType<typeof vi.fn>

function restoreProperty(
  target: object,
  property: PropertyKey,
  descriptor: PropertyDescriptor | undefined,
) {
  if (descriptor) {
    Object.defineProperty(target, property, descriptor)
  } else {
    Reflect.deleteProperty(target, property)
  }
}

beforeEach(() => {
  scrollLeft = 0
  scrollTop = 0
  originalScrollX = Object.getOwnPropertyDescriptor(window, 'scrollX')
  originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
  originalScrollTo = Object.getOwnPropertyDescriptor(window, 'scrollTo')
  originalScrollIntoView = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollIntoView',
  )

  Object.defineProperty(window, 'scrollX', {
    configurable: true,
    get: () => scrollLeft,
  })
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => scrollTop,
  })
  scrollToMock = vi.fn((position: ScrollToOptions) => {
    scrollLeft = position.left ?? 0
    scrollTop = position.top ?? 0
  })
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: scrollToMock,
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  sessionStorage.clear()
})

afterEach(() => {
  restoreProperty(window, 'scrollX', originalScrollX)
  restoreProperty(window, 'scrollY', originalScrollY)
  restoreProperty(window, 'scrollTo', originalScrollTo)
  restoreProperty(
    HTMLElement.prototype,
    'scrollIntoView',
    originalScrollIntoView,
  )
  sessionStorage.clear()
  vi.restoreAllMocks()
})

function BackButton() {
  const navigate = useNavigate()
  return <button onClick={() => navigate(-1)}>Back</button>
}

function DelayedSectionPage() {
  const [isLoaded, setIsLoaded] = useState(false)
  return (
    <>
      <button onClick={() => setIsLoaded(true)}>Load section</button>
      {isLoaded && <div id="late-section">Late section</div>}
    </>
  )
}

describe('RouteScrollManager', () => {
  it('starts refreshed pages at the top instead of restoring the old position', () => {
    const key = `refresh-${Math.random()}`
    sessionStorage.setItem(`journal-scroll-position:${key}`, '0,440')
    scrollTop = 500

    render(
      <MemoryRouter initialEntries={[{ pathname: '/article', key }]}>
        <RouteScrollManager />
        <Routes>
          <Route path="/article" element={<p>Article</p>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(scrollToMock).toHaveBeenCalledWith({
      left: 0,
      top: 0,
      behavior: 'instant',
    })
    expect(sessionStorage.getItem(`journal-scroll-position:${key}`)).toBeNull()
  })

  it('starts new routes at the top and restores saved positions on back navigation', async () => {
    const homeKey = `home-${Math.random()}`
    const articleKey = `article-${Math.random()}`

    render(
      <MemoryRouter
        initialEntries={[
          { pathname: '/home', key: homeKey },
          { pathname: '/article', key: articleKey },
        ]}
        initialIndex={1}
      >
        <RouteScrollManager />
        <Routes>
          <Route
            path="/home"
            element={
              <>
                <p>Home</p>
                <Link to="/article">Open article</Link>
              </>
            }
          />
          <Route
            path="/article"
            element={
              <>
                <p>Article</p>
                <Link to="/other">Open other page</Link>
              </>
            }
          />
          <Route
            path="/other"
            element={
              <>
                <p>Other page</p>
                <BackButton />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )

    scrollTop = 320
    fireEvent.scroll(window)
    fireEvent.click(screen.getByRole('link', { name: 'Open other page' }))
    expect(scrollTop).toBe(0)

    scrollTop = 140
    fireEvent.scroll(window)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(await screen.findByText('Article')).toBeInTheDocument()
    expect(scrollTop).toBe(320)
    expect(scrollToMock).toHaveBeenLastCalledWith({
      left: 0,
      top: 320,
      behavior: 'instant',
    })
  })

  it('scrolls to a hash target when it appears after route navigation', async () => {
    render(
      <MemoryRouter initialEntries={['/home']}>
        <RouteScrollManager />
        <Routes>
          <Route
            path="/home"
            element={<Link to="/article#late-section">Open section</Link>}
          />
          <Route path="/article" element={<DelayedSectionPage />} />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Open section' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load section' }))

    await waitFor(() =>
      expect(
        HTMLElement.prototype.scrollIntoView,
      ).toHaveBeenCalledWith({ behavior: 'instant' }),
    )
  })
})
