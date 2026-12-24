import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

const QALADESK_SCRIPT_ID = 'qaladesk-widget-script'
const QALADESK_SCRIPT_SRC = 'https://www.qaladesk.com/widget.js'
const QALADESK_BOT_ID = 'e7d09018-6cef-4dd4-96aa-9cada2cbeba4'
const QALADESK_IFRAME_SRC = `https://www.qaladesk.com/widget/${QALADESK_BOT_ID}`
const FALLBACK_DELAY_MS = 4000
const MIN_WIDGET_HEIGHT = 120
// The vendor script appends these elements and exposes no teardown API.
const QALADESK_ELEMENT_IDS = [
  'QALADESK-bubble',
  'QALADESK-pulse',
  'QALADESK-pulse2',
  'QALADESK-dot',
  'QALADESK-tip',
  'QALADESK-iframe-container',
]

const originalDisplays = new WeakMap<
  HTMLElement,
  { value: string; priority: string }
>()

let publicLayoutActive = false
let mobileNavigationOpen = false
let originalBodyOverflow: string | null = null

function findPanel(): HTMLElement | null {
  return document.getElementById('QALADESK-iframe-container')
}

function isPanelOpen(panel: HTMLElement | null): boolean {
  if (!panel) return false
  if (panel.classList.contains('open')) return true
  if (panel.hidden) return false
  return panel.getBoundingClientRect().width > 0 && panel.style.display !== 'none'
}

function setBodyOverflowLocked(locked: boolean) {
  if (locked) {
    if (document.body.style.overflow !== 'hidden') {
      document.body.style.overflow = 'hidden'
    }
    return
  }
  if (document.body.style.overflow === 'hidden') {
    document.body.style.overflow = originalBodyOverflow ?? ''
  }
}

function updateWidgetVisibility() {
  const isVisible = publicLayoutActive && !mobileNavigationOpen
  const chatPanel = findPanel()

  setBodyOverflowLocked(isVisible && Boolean(chatPanel && isPanelOpen(chatPanel)))

  const alwaysHidden = new Set([
    'QALADESK-pulse',
    'QALADESK-pulse2',
    'QALADESK-dot',
    'QALADESK-tip',
  ])

  for (const id of QALADESK_ELEMENT_IDS) {
    const element = document.getElementById(id)
    if (!element) continue

    if (alwaysHidden.has(id)) {
      if (
        element.style.getPropertyValue('display') === 'none'
        && element.style.getPropertyPriority('display') === 'important'
      ) {
        continue
      }
      element.style.setProperty('display', 'none', 'important')
      continue
    }

    if (!isVisible) {
      if (!originalDisplays.has(element)) {
        originalDisplays.set(element, {
          value: element.style.getPropertyValue('display'),
          priority: element.style.getPropertyPriority('display'),
        })
      }
      if (
        element.style.getPropertyValue('display') === 'none'
        && element.style.getPropertyPriority('display') === 'important'
      ) {
        continue
      }
      element.style.setProperty('display', 'none', 'important')
      continue
    }

    const originalDisplay = originalDisplays.get(element)
    if (!originalDisplay) continue
    if (originalDisplay.value) {
      element.style.setProperty(
        'display',
        originalDisplay.value,
        originalDisplay.priority,
      )
    } else {
      element.style.removeProperty('display')
    }
    originalDisplays.delete(element)
  }
}

function closeVendorPanel() {
  const panel = findPanel()
  const bubble = document.getElementById('QALADESK-bubble')

  if (panel && isPanelOpen(panel)) {
    // The vendor toggles the panel through its launcher button.
    if (bubble) {
      bubble.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      )
    }
    // Fallback if the vendor keeps inline styles: hide it ourselves.
    if (isPanelOpen(panel)) {
      panel.classList.remove('open')
      panel.style.setProperty('display', 'none', 'important')
    }
  }

  if (document.body.style.overflow === 'hidden') {
    document.body.style.overflow = originalBodyOverflow ?? ''
  }
}

function widgetAreaIsEmpty(): boolean {
  const container = findPanel()
  if (!container) return true
  const iframe =
    document.getElementById('QALADESK-iframe')
    ?? container.querySelector('iframe')
  if (!iframe) return true
  const rect = iframe.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  return (
    rect.height < MIN_WIDGET_HEIGHT
    || rect.width < 80
    || containerRect.height < MIN_WIDGET_HEIGHT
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
  const [panelOpen, setPanelOpen] = useState(false)
  const [fallbackVisible, setFallbackVisible] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const lastOpenRef = useRef(false)
  const syncScheduledRef = useRef(false)
  const isPrivateWorkflow = [
    '/account',
    '/article-payment/return',
    '/community',
    '/event-payment/return',
    '/forgot-password',
    '/login',
    '/membership/payment/return',
    '/product-payment/return',
    '/register',
  ].includes(pathname)

  const applyOpenState = useCallback((open: boolean, force = false) => {
    if (!force && open === lastOpenRef.current) return
    lastOpenRef.current = open
    setPanelOpen(open)
    document.body.classList.toggle('qaladesk-panel-open', open)
    const bubble = document.getElementById('QALADESK-bubble')
    if (bubble) {
      bubble.setAttribute('aria-label', open ? 'Close chat' : 'Open chat')
      bubble.setAttribute('data-open', open ? 'true' : 'false')
    }
    if (!open) setFallbackVisible(false)
  }, [])

  const syncPanel = useCallback(() => {
    const panel = findPanel()
    const open = publicLayoutActive && isPanelOpen(panel)
    // Only write DOM state when the open state really changes. Writing on every
    // mutation used to re-trigger our own body observer and stall the iframe.
    applyOpenState(open)
    updateWidgetVisibility()
  }, [applyOpenState])

  const scheduleSync = useCallback(() => {
    if (syncScheduledRef.current) return
    syncScheduledRef.current = true
    const run = () => {
      syncScheduledRef.current = false
      syncPanel()
    }
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(run)
    } else {
      window.setTimeout(run, 0)
    }
  }, [syncPanel])

  useEffect(() => {
    publicLayoutActive = !isPrivateWorkflow
    if (originalBodyOverflow === null) {
      originalBodyOverflow = document.body.style.overflow
    }

    if (isPrivateWorkflow) {
      mobileNavigationOpen = false
      applyOpenState(false, true)
      updateWidgetVisibility()
      return () => {
        publicLayoutActive = false
        updateWidgetVisibility()
      }
    }

    const mobileNavigation = document.getElementById('mobile-navigation')
    mobileNavigationOpen =
      mobileNavigation?.getAttribute('data-open') === 'true'
    updateWidgetVisibility()

    const syncMobileNavigation = () => {
      mobileNavigationOpen =
        mobileNavigation?.getAttribute('data-open') === 'true'
      updateWidgetVisibility()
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
      script
      && (
        script.src !== QALADESK_SCRIPT_SRC
        || script.dataset.botId !== QALADESK_BOT_ID
      )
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

    // Watch for the vendor script adding the panel or toggling its class.
    let widgetObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined') {
      widgetObserver = new MutationObserver(scheduleSync)
      widgetObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      })
    }

    syncPanel()

    return () => {
      navigationObserver?.disconnect()
      widgetObserver?.disconnect()
      publicLayoutActive = false
      mobileNavigationOpen = false
      setBodyOverflowLocked(false)
      updateWidgetVisibility()
    }
  }, [applyOpenState, isPrivateWorkflow, scheduleSync, syncPanel])

  // Safety net: never leave a blank panel if the widget does not paint.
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

  // Escape closes the open chat panel and returns to the round launcher.
  useEffect(() => {
    if (!panelOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      closeVendorPanel()
      applyOpenState(false)
      window.setTimeout(() => {
        const bubble = document.getElementById('QALADESK-bubble')
        bubble?.focus?.()
      }, 0)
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

  if (!panelOpen) return null

  return (
    <div className="qaladesk-layer" key={retryCount}>
      <div className="qaladesk-close-header">
        <span className="qaladesk-close-title">Chat with The Journal</span>
        <button
          aria-label="Close chat"
          className="qaladesk-close-button"
          onClick={handleClose}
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
    </div>
  )
}

export default QalaDeskWidget
