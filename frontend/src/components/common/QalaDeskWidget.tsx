import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

const QALADESK_SCRIPT_ID = 'qaladesk-widget-script'
const QALADESK_SCRIPT_SRC = 'https://www.qaladesk.com/widget.js'
const QALADESK_BOT_ID = 'e7d09018-6cef-4dd4-96aa-9cada2cbeba4'
const QALADESK_IFRAME_SRC = `https://www.qaladesk.com/widget/${QALADESK_BOT_ID}`
const FALLBACK_DELAY_MS = 4000
const MIN_WIDGET_HEIGHT = 200

const PRIVATE_WORKFLOW_PATHS = [
  '/account',
  '/article-payment/return',
  '/community',
  '/event-payment/return',
  '/forgot-password',
  '/login',
  '/membership/payment/return',
  '/product-payment/return',
  '/register',
]

/*
 * One source of truth for the widget panel. The vendor widget currently
 * offers only open and close controls, so "minimised" and "expanded" are
 * modelled here for completeness and mapped to the closed/open layouts.
 */
type PanelState = 'closed' | 'open' | 'minimised' | 'expanded'

function isVisibleState(state: PanelState): boolean {
  return state === 'open' || state === 'expanded'
}

function findPanel(): HTMLElement | null {
  return document.getElementById('QALADESK-iframe-container')
}

function findBubble(): HTMLElement | null {
  return document.getElementById('QALADESK-bubble')
}

function vendorPanelIsOpen(panel: HTMLElement | null): boolean {
  if (!panel) return false
  if (panel.classList.contains('open')) return true
  if (panel.hidden) return false
  const inlineDisplay = panel.style.display
  if (inlineDisplay === 'none' || inlineDisplay === 'hidden') return false
  return inlineDisplay !== ''
}

/*
 * Ask the vendor to close by using the same event its own launcher listens
 * for. The live vendor script binds `pointerup` (with a click fallback on
 * older browsers), so a synthetic MouseEvent('click') alone left its internal
 * open flag inverted and broke every second open.
 */
function closeVendorPanel() {
  if (!vendorPanelIsOpen(findPanel())) return
  const bubble = findBubble()
  if (!bubble) return
  if (typeof window.PointerEvent === 'function') {
    bubble.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, cancelable: true }),
    )
  }
  // Vendors (and tests) that only listen to click toggle here instead.
  if (vendorPanelIsOpen(findPanel())) {
    bubble.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    )
  }
}

function widgetAreaIsEmpty(): boolean {
  const container = findPanel()
  if (!container) return true
  const iframe = document.getElementById('QALADESK-iframe')
  if (!iframe) return true
  const rect = iframe.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  return (
    rect.height < MIN_WIDGET_HEIGHT ||
    rect.width < 80 ||
    containerRect.height < MIN_WIDGET_HEIGHT
  )
}

function panelGeometryIsValid(panel: HTMLElement | null): boolean {
  if (!panel) return false
  const rect = panel.getBoundingClientRect()
  return (
    rect.height >= MIN_WIDGET_HEIGHT &&
    rect.width >= 160 &&
    rect.top >= -0.5 &&
    rect.left >= -0.5 &&
    rect.right <= window.innerWidth + 0.5 &&
    rect.bottom <= window.innerHeight + 0.5
  )
}

function reloadVendorIframe() {
  const container = findPanel()
  if (!container) return
  const current = document.getElementById('QALADESK-iframe')
  const src = current?.getAttribute('src') || QALADESK_IFRAME_SRC
  current?.remove()
  const replacement = document.createElement('iframe')
  replacement.id = 'QALADESK-iframe'
  replacement.src = src
  replacement.allow = 'microphone'
  container.appendChild(replacement)
}

interface QalaDeskWidgetProps {
  contactEmail?: string
}

function QalaDeskWidget({ contactEmail }: QalaDeskWidgetProps) {
  const { pathname } = useLocation()
  const [panelState, setPanelState] = useState<PanelState>('closed')
  const [fallbackVisible, setFallbackVisible] = useState(false)
  const [retryCount, setRetryCount] = useState(0)

  const panelStateRef = useRef<PanelState>('closed')
  const mountedRef = useRef(true)
  const pathnameRef = useRef(pathname)
  const baselineOverflowRef = useRef<string | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const syncTimerRef = useRef<number | null>(null)
  const mobileNavRef = useRef<HTMLElement | null>(null)

  pathnameRef.current = pathname
  const isOpen = isVisibleState(panelState)

  const applyState = useCallback((next: PanelState) => {
    const open = isVisibleState(next)
    // Always stamp the launcher so its icon matches the real state, even
    // when the vendor script appears after the widget first mounted.
    const bubble = findBubble()
    if (bubble) {
      bubble.setAttribute('aria-label', open ? 'Close chat' : 'Open chat')
      bubble.setAttribute('data-open', open ? 'true' : 'false')
      if (
        !bubble.hasAttribute('tabindex') &&
        !['BUTTON', 'A'].includes(bubble.tagName)
      ) {
        bubble.setAttribute('tabindex', '-1')
      }
    }
    if (panelStateRef.current === next) return
    const wasOpen = isVisibleState(panelStateRef.current)
    panelStateRef.current = next
    if (mountedRef.current) setPanelState(next)

    document.body.classList.toggle('qaladesk-panel-open', open)

    if (open) {
      // Capture the page's own overflow the first time we lock it, but never
      // save the vendor's own "hidden" write (mobile) as the baseline.
      const current = document.body.style.overflow
      if (baselineOverflowRef.current === null) {
        baselineOverflowRef.current = current === 'hidden' ? '' : current
      } else if (current !== 'hidden' && current !== '') {
        baselineOverflowRef.current = current
      }
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = baselineOverflowRef.current ?? ''
      if (mountedRef.current) setFallbackVisible(false)
      if (wasOpen && mountedRef.current) {
        window.setTimeout(() => {
          if (mountedRef.current) findBubble()?.focus?.()
        }, 0)
      }
    }
  }, [])

  const syncPanel = useCallback(() => {
    if (!mountedRef.current) return
    const hiddenByLayout =
      document.body.classList.contains('qaladesk-widget-hidden') ||
      PRIVATE_WORKFLOW_PATHS.includes(pathnameRef.current)
    const open = !hiddenByLayout && vendorPanelIsOpen(findPanel())
    applyState(open ? 'open' : 'closed')
  }, [applyState])

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current)
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null
      syncPanel()
    }, 0)
  }, [syncPanel])

  const ensureVendorScript = useCallback(() => {
    let script = document.getElementById(
      QALADESK_SCRIPT_ID,
    ) as HTMLScriptElement | null
    if (
      script &&
      (script.src !== QALADESK_SCRIPT_SRC ||
        script.dataset.botId !== QALADESK_BOT_ID)
    ) {
      console.error('A conflicting QalaDesk script is already present.')
      return
    }
    if (script) return
    script = document.createElement('script')
    script.id = QALADESK_SCRIPT_ID
    script.src = QALADESK_SCRIPT_SRC
    script.async = true
    script.dataset.botId = QALADESK_BOT_ID
    script.addEventListener(
      'load',
      () => {
        script!.dataset.qaladeskLoaded = 'true'
        scheduleSync()
      },
      { once: true },
    )
    script.addEventListener(
      'error',
      () => console.error('The QalaDesk widget script failed to load.'),
      { once: true },
    )
    document.body.appendChild(script)
  }, [scheduleSync])

  // Mount once: baseline overflow, observers and global listeners live for the
  // whole lifetime of the single widget instance and are cleaned up together.
  useEffect(() => {
    mountedRef.current = true
    baselineOverflowRef.current = document.body.style.overflow

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isVisibleState(panelStateRef.current)) {
        return
      }
      closeVendorPanel()
      applyState('closed')
    }
    const handleOverlay = () => {
      if (!isVisibleState(panelStateRef.current)) return
      closeVendorPanel()
      applyState('closed')
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('journal:overlay-open', handleOverlay)

    const mobileNavigation = document.getElementById('mobile-navigation')
    mobileNavRef.current = mobileNavigation
    const navigationObserver =
      mobileNavigation && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            const navOpen =
              mobileNavigation.getAttribute('data-open') === 'true'
            if (navOpen) {
              closeVendorPanel()
              applyState('closed')
            }
            document.body.classList.toggle(
              'qaladesk-widget-hidden',
              navOpen || PRIVATE_WORKFLOW_PATHS.includes(pathnameRef.current),
            )
            scheduleSync()
          })
        : null
    if (mobileNavigation && navigationObserver) {
      navigationObserver.observe(mobileNavigation, {
        attributes: true,
        attributeFilter: ['data-open'],
      })
    }

    let widgetObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined') {
      widgetObserver = new MutationObserver((records) => {
        const wrapper = wrapperRef.current
        const meaningful = records.some((record) => {
          const target = record.target as Node
          // Our own body classes and our own wrapper never trigger a sync.
          if (
            record.type === 'attributes' &&
            target === document.body &&
            record.attributeName === 'class'
          ) {
            return false
          }
          if (
            wrapper &&
            (target === wrapper || wrapper.contains(target))
          ) {
            return false
          }
          return true
        })
        if (meaningful) scheduleSync()
      })
      widgetObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      })
    }

    return () => {
      mountedRef.current = false
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('journal:overlay-open', handleOverlay)
      navigationObserver?.disconnect()
      widgetObserver?.disconnect()
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current)
        syncTimerRef.current = null
      }
      closeVendorPanel()
      document.body.classList.remove('qaladesk-panel-open')
      document.body.classList.add('qaladesk-widget-hidden')
      document.body.style.overflow = baselineOverflowRef.current ?? ''
    }
  }, [applyState, scheduleSync])

  // Route changes always close the panel, unlock scrolling, and load the
  // vendor script lazily the first time a public route is visited.
  useEffect(() => {
    const isPrivate = PRIVATE_WORKFLOW_PATHS.includes(pathname)
    closeVendorPanel()
    applyState('closed')
    if (isPrivate) {
      document.body.classList.add('qaladesk-widget-hidden')
      return
    }
    const navOpen =
      mobileNavRef.current?.getAttribute('data-open') === 'true'
    document.body.classList.toggle('qaladesk-widget-hidden', Boolean(navOpen))
    ensureVendorScript()
    scheduleSync()
  }, [applyState, ensureVendorScript, pathname, scheduleSync])

  // Focus our close button whenever the panel opens.
  useEffect(() => {
    if (!isOpen) return
    const timer = window.setTimeout(() => {
      closeButtonRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [isOpen])

  // Geometry safety net: CSS sizes the panel, so an out-of-viewport panel
  // means the vendor layout fought back. Show the calm fallback instead.
  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    const check = () => {
      if (cancelled || !mountedRef.current) return
      if (!panelGeometryIsValid(findPanel())) setFallbackVisible(true)
    }
    let frame: number | null = null
    if (typeof window.requestAnimationFrame === 'function') {
      frame = window.requestAnimationFrame(check)
    }
    const timer = window.setTimeout(check, 60)
    return () => {
      cancelled = true
      if (frame !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(frame)
      }
      window.clearTimeout(timer)
    }
  }, [isOpen, retryCount])

  // Four-second fallback when the widget content never paints.
  useEffect(() => {
    if (!isOpen) {
      setFallbackVisible(false)
      return
    }
    const timer = window.setTimeout(() => {
      if (mountedRef.current && widgetAreaIsEmpty()) setFallbackVisible(true)
    }, FALLBACK_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [isOpen, retryCount])

  const handleClose = useCallback(() => {
    closeVendorPanel()
    applyState('closed')
  }, [applyState])

  const handleRetry = useCallback(() => {
    setFallbackVisible(false)
    reloadVendorIframe()
    setRetryCount((count) => count + 1)
  }, [])

  return (
    <div
      aria-hidden={!isOpen}
      className="qaladesk-wrapper"
      data-open={isOpen ? 'true' : 'false'}
      data-state={panelState}
      ref={wrapperRef}
    >
      {isOpen && (
        <>
          <div className="qaladesk-close-header">
            <span className="qaladesk-close-title">Chat with The Journal</span>
            <button
              aria-label="Close chat"
              autoFocus
              className="qaladesk-close-button"
              onClick={handleClose}
              ref={closeButtonRef}
              type="button"
            >
              <X aria-hidden="true" size={20} />
            </button>
          </div>
          {fallbackVisible && (
            <div
              aria-live="polite"
              className="qaladesk-fallback"
              role="status"
            >
              <p className="qaladesk-fallback-title">
                Chat is taking a moment to load
              </p>
              <p className="qaladesk-fallback-copy">
                Check your connection and try again, or come back in a minute.
              </p>
              <div className="qaladesk-fallback-actions">
                <button
                  className="qaladesk-fallback-retry"
                  onClick={handleRetry}
                  type="button"
                >
                  Retry
                </button>
                {contactEmail && (
                  <a
                    className="qaladesk-fallback-email"
                    href={`mailto:${contactEmail}`}
                  >
                    Send us an email instead
                  </a>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default QalaDeskWidget
