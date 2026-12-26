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

// Single saved body-overflow value shared by every lock. It is always restored
// on close, on unmount, and on route changes.
let savedBodyOverflow: string | null = null
let bodyScrollLocked = false

function lockBodyScroll() {
  if (!bodyScrollLocked) {
    savedBodyOverflow = document.body.style.overflow
    bodyScrollLocked = true
  }
  document.body.style.overflow = 'hidden'
}

function unlockBodyScroll() {
  if (!bodyScrollLocked) return
  document.body.style.overflow = savedBodyOverflow ?? ''
  savedBodyOverflow = null
  bodyScrollLocked = false
}

function findPanel(): HTMLElement | null {
  return document.getElementById('QALADESK-iframe-container')
}

function isVendorPanelOpen(panel: HTMLElement | null): boolean {
  if (!panel) return false
  if (panel.classList.contains('open')) return true
  if (panel.hidden) return false
  const inlineDisplay = panel.style.display
  if (inlineDisplay === 'none' || inlineDisplay === 'hidden') return false
  return inlineDisplay !== ''
}

function closeVendorPanel() {
  const panel = findPanel()
  const bubble = document.getElementById('QALADESK-bubble')
  if (!panel || !bubble) return
  if (isVendorPanelOpen(panel)) {
    // The vendor owns its open state; ask its own launcher button to close.
    // We never write inline styles or classes on vendor elements.
    bubble.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    )
  }
}

function widgetAreaIsEmpty(): boolean {
  const container = findPanel()
  if (!container) return true
  const iframe =
    document.getElementById('QALADESK-iframe') ??
    container.querySelector('iframe')
  if (!iframe) return true
  const rect = iframe.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  return (
    rect.height < MIN_WIDGET_HEIGHT ||
    rect.width < 80 ||
    containerRect.height < MIN_WIDGET_HEIGHT
  )
}

function resetWrapper(wrapper: HTMLElement | null) {
  if (!wrapper) return
  for (const property of [
    '--qaladesk-vh',
    '--qaladesk-top',
    '--qaladesk-height',
    '--qaladesk-bottom',
  ]) {
    wrapper.style.removeProperty(property)
  }
  // Force a style/layout reflow after clearing our variables.
  void wrapper.offsetHeight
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
  const [panelOpen, setPanelOpen] = useState(false)
  const [fallbackVisible, setFallbackVisible] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const lastOpenRef = useRef(false)
  const syncScheduledRef = useRef(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const isPrivateWorkflow = PRIVATE_WORKFLOW_PATHS.includes(pathname)

  const applyOpenState = useCallback((open: boolean, force = false) => {
    if (!force && open === lastOpenRef.current) return
    const wasOpen = lastOpenRef.current
    lastOpenRef.current = open
    setPanelOpen(open)
    document.body.classList.toggle('qaladesk-panel-open', open)
    const bubble = document.getElementById('QALADESK-bubble')
    if (bubble) {
      bubble.setAttribute('aria-label', open ? 'Close chat' : 'Open chat')
      bubble.setAttribute('data-open', open ? 'true' : 'false')
      if (
        open &&
        !bubble.hasAttribute('tabindex') &&
        !['BUTTON', 'A'].includes(bubble.tagName)
      ) {
        bubble.setAttribute('tabindex', '-1')
      }
    }
    if (open) {
      lockBodyScroll()
    } else {
      unlockBodyScroll()
      setFallbackVisible(false)
      resetWrapper(wrapperRef.current)
      if (wasOpen) {
        window.setTimeout(() => {
          const launcher = document.getElementById('QALADESK-bubble')
          launcher?.focus?.()
        }, 0)
      }
    }
  }, [])

  const syncPanel = useCallback(() => {
    const panel = findPanel()
    const hiddenByLayout = document.body.classList.contains(
      'qaladesk-widget-hidden',
    )
    const open = !hiddenByLayout && isVendorPanelOpen(panel)
    if (open) {
      applyOpenState(true)
    } else if (lastOpenRef.current) {
      applyOpenState(false)
    }
  }, [applyOpenState])

  const scheduleSync = useCallback(() => {
    if (syncScheduledRef.current) return
    syncScheduledRef.current = true
    const run = () => {
      syncScheduledRef.current = false
      syncPanel()
    }
    window.setTimeout(run, 0)
  }, [syncPanel])

  // Load the vendor script on public routes and show or hide the launcher.
  useEffect(() => {
    if (isPrivateWorkflow) {
      document.body.classList.add('qaladesk-widget-hidden')
      closeVendorPanel()
      applyOpenState(false, true)
      return
    }

    document.body.classList.remove('qaladesk-widget-hidden')
    const mobileNavigation = document.getElementById('mobile-navigation')
    const syncMobileNavigation = () => {
      const navOpen = mobileNavigation?.getAttribute('data-open') === 'true'
      if (navOpen) {
        closeVendorPanel()
        applyOpenState(false)
      }
      document.body.classList.toggle('qaladesk-widget-hidden', navOpen)
    }

    let navigationObserver: MutationObserver | null = null
    if (mobileNavigation) {
      navigationObserver = new MutationObserver(syncMobileNavigation)
      navigationObserver.observe(mobileNavigation, {
        attributes: true,
        attributeFilter: ['data-open'],
      })
    }

    let script = document.getElementById(
      QALADESK_SCRIPT_ID,
    ) as HTMLScriptElement | null

    if (
      script &&
      (script.src !== QALADESK_SCRIPT_SRC ||
        script.dataset.botId !== QALADESK_BOT_ID)
    ) {
      console.error('A conflicting QalaDesk script is already present.')
    } else if (!script) {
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
    }

    let widgetObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined') {
      widgetObserver = new MutationObserver((records) => {
        // Our own body class toggles must never re-trigger a sync loop.
        const meaningful = records.some(
          (record) =>
            !(
              record.type === 'attributes' &&
              record.target === document.body &&
              record.attributeName === 'class'
            ),
        )
        if (meaningful) scheduleSync()
      })
      widgetObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      })
    }

    syncMobileNavigation()
    syncPanel()

    return () => {
      navigationObserver?.disconnect()
      widgetObserver?.disconnect()
    }
    // pathname changes re-run this effect so private routes stay clean.
  }, [applyOpenState, isPrivateWorkflow, pathname, scheduleSync, syncPanel])

  // Route changes always close the panel and unlock body scrolling.
  useEffect(() => {
    closeVendorPanel()
    applyOpenState(false, true)
  }, [applyOpenState, pathname])

  // Unmount: restore scrolling, close our state, and hide the vendor launcher
  // because private layouts do not mount this widget at all.
  useEffect(
    () => () => {
      unlockBodyScroll()
      document.body.classList.remove('qaladesk-panel-open')
      document.body.classList.add('qaladesk-widget-hidden')
    },
    [],
  )

  // Focus the close button when the panel opens.
  useEffect(() => {
    if (!panelOpen) return
    const timer = window.setTimeout(() => {
      closeButtonRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [panelOpen])

  // Safety net on every open: the panel must sit inside the viewport and be
  // at least 200px tall. Otherwise reset our wrapper and offer the fallback.
  useEffect(() => {
    if (!panelOpen) return
    let cancelled = false
    const checkGeometry = () => {
      if (cancelled) return
      const wrapper = wrapperRef.current
      const panel = findPanel()
      if (!wrapper || !panel) {
        setFallbackVisible(true)
        return
      }
      const isInsideViewport = (rect: DOMRect) =>
        rect.height >= MIN_WIDGET_HEIGHT &&
        rect.width >= 160 &&
        rect.top >= -0.5 &&
        rect.left >= -0.5 &&
        rect.right <= window.innerWidth + 0.5 &&
        rect.bottom <= window.innerHeight + 0.5
      let rect = panel.getBoundingClientRect()
      if (!isInsideViewport(rect)) {
        resetWrapper(wrapper)
        rect = panel.getBoundingClientRect()
        if (!isInsideViewport(rect)) setFallbackVisible(true)
      }
    }
    let frame: number | null = null
    let timer: number | null = null
    if (typeof window.requestAnimationFrame === 'function') {
      frame = window.requestAnimationFrame(checkGeometry)
    }
    timer = window.setTimeout(checkGeometry, 60)
    return () => {
      cancelled = true
      if (frame !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(frame)
      }
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [panelOpen, retryCount])

  // Four-second fallback when the widget content never paints.
  useEffect(() => {
    if (!panelOpen) {
      setFallbackVisible(false)
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      if (active && widgetAreaIsEmpty()) setFallbackVisible(true)
    }, FALLBACK_DELAY_MS)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [panelOpen, retryCount])

  // Escape closes the open chat panel and returns focus to the launcher.
  useEffect(() => {
    if (!panelOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      closeVendorPanel()
      applyOpenState(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [applyOpenState, panelOpen])

  // Auto-close the chat when a cart drawer or checkout dialog opens.
  useEffect(() => {
    if (!panelOpen) return
    const handleOverlay = () => {
      closeVendorPanel()
      applyOpenState(false)
    }
    window.addEventListener('journal:overlay-open', handleOverlay)
    return () => window.removeEventListener('journal:overlay-open', handleOverlay)
  }, [applyOpenState, panelOpen])

  const handleClose = useCallback(() => {
    closeVendorPanel()
    applyOpenState(false)
  }, [applyOpenState])

  const handleRetry = useCallback(() => {
    setFallbackVisible(false)
    reloadVendorIframe()
    setRetryCount((count) => count + 1)
  }, [])

  // Mount the wrapper once. Closing only flips data-open on our own element.
  return (
    <div
      aria-hidden={!panelOpen}
      className="qaladesk-wrapper"
      data-open={panelOpen ? 'true' : 'false'}
      ref={wrapperRef}
    >
      {panelOpen && (
        <>
          <div className="qaladesk-close-header">
            <span className="qaladesk-close-title">Chat with The Journal</span>
            <button
              aria-label="Close chat"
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
