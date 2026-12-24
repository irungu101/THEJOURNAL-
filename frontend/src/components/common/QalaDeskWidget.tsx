import { Maximize2, Minimize2, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

const QALADESK_SCRIPT_ID = 'qaladesk-widget-script'
const QALADESK_SCRIPT_SRC = 'https://www.qaladesk.com/widget.js'
const QALADESK_BOT_ID = 'e7d09018-6cef-4dd4-96aa-9cada2cbeba4'
// The vendor script appends these elements and exposes no teardown API.
const QALADESK_ELEMENT_IDS = [
  'QALADESK-bubble',
  'QALADESK-pulse',
  'QALADESK-pulse2',
  'QALADESK-dot',
  'QALADESK-tip',
  'QALADESK-iframe-container',
]

type PanelRect = { top: number; left: number; width: number; height: number }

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

function readPanelRect(panel: HTMLElement | null): PanelRect | null {
  if (!panel) return null
  const rect = panel.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  }
}

function updateWidgetVisibility() {
  const isVisible = publicLayoutActive && !mobileNavigationOpen
  const chatPanel = findPanel()

  if (!isVisible && document.body.style.overflow === 'hidden') {
    document.body.style.overflow = originalBodyOverflow ?? ''
  } else if (isVisible && chatPanel && isPanelOpen(chatPanel)) {
    document.body.style.overflow = 'hidden'
  }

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

function QalaDeskWidget() {
  const { pathname } = useLocation()
  const [panelOpen, setPanelOpen] = useState(false)
  const [panelRect, setPanelRect] = useState<PanelRect | null>(null)
  const [expanded, setExpanded] = useState(false)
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

  const syncPanel = useCallback(() => {
    const panel = findPanel()
    const open = publicLayoutActive && isPanelOpen(panel)
    if (!open) setExpanded(false)
    setPanelOpen(open)
    setPanelRect(open ? readPanelRect(panel) : null)
    // Keep the launcher icon and label in step with the real panel state.
    document.body.classList.toggle('qaladesk-panel-open', open)
    const bubble = document.getElementById('QALADESK-bubble')
    if (bubble) {
      bubble.setAttribute('aria-label', open ? 'Close chat' : 'Open chat')
      bubble.setAttribute('data-open', open ? 'true' : 'false')
    }
    updateWidgetVisibility()
  }, [])

  useEffect(() => {
    publicLayoutActive = !isPrivateWorkflow
    if (originalBodyOverflow === null) {
      originalBodyOverflow = document.body.style.overflow
    }

    if (isPrivateWorkflow) {
      mobileNavigationOpen = false
      setPanelOpen(false)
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
          updateWidgetVisibility()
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

    // Watch for the vendor script adding or opening the panel.
    let widgetObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined') {
      widgetObserver = new MutationObserver(syncPanel)
      widgetObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      })
    }

    // Layout can settle a frame or two after a resize (CSS media queries).
    // Re-read the panel box so the fixed header follows the panel exactly.
    const resizeTimers: number[] = []
    const handleResize = () => {
      syncPanel()
      window.requestAnimationFrame(() => syncPanel())
      resizeTimers.push(window.setTimeout(() => syncPanel(), 120))
    }
    window.addEventListener('resize', handleResize)
    window.visualViewport?.addEventListener('resize', handleResize)
    syncPanel()

    return () => {
      navigationObserver?.disconnect()
      widgetObserver?.disconnect()
      resizeTimers.forEach((timer) => window.clearTimeout(timer))
      window.removeEventListener('resize', handleResize)
      window.visualViewport?.removeEventListener('resize', handleResize)
      publicLayoutActive = false
      mobileNavigationOpen = false
      updateWidgetVisibility()
    }
  }, [isPrivateWorkflow, syncPanel])

  // Escape closes the open chat panel and returns to the round launcher.
  useEffect(() => {
    if (!panelOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      closeVendorPanel()
      setPanelOpen(false)
      setPanelRect(null)
      window.setTimeout(() => {
        const bubble = document.getElementById('QALADESK-bubble')
        bubble?.focus?.()
      }, 0)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [panelOpen])

  // Auto-close the chat when a cart drawer or checkout dialog opens.
  useEffect(() => {
    if (!panelOpen) return
    const handleOverlay = () => {
      closeVendorPanel()
      setPanelOpen(false)
      setPanelRect(null)
    }
    window.addEventListener('journal:overlay-open', handleOverlay)
    return () => window.removeEventListener('journal:overlay-open', handleOverlay)
  }, [panelOpen])

  const handleClose = useCallback(() => {
    closeVendorPanel()
    setPanelOpen(false)
    setPanelRect(null)
    setExpanded(false)
  }, [])

  // Keep the full-workspace state on the body so CSS can widen the vendor panel.
  useEffect(() => {
    document.body.classList.toggle('qaladesk-expanded', panelOpen && expanded)
    return () => document.body.classList.remove('qaladesk-expanded')
  }, [expanded, panelOpen])

  if (!panelOpen) return null

  const isFullWidth = panelRect && panelRect.width >= window.innerWidth - 2
  const headerStyle =
    expanded || isFullWidth
      ? { top: 0, left: 0, width: '100vw' }
      : panelRect
        ? {
            top: panelRect.top,
            left: panelRect.left,
            width: panelRect.width,
          }
        : undefined

  return (
    <div
      className="qaladesk-close-header"
      data-sticky="true"
      style={headerStyle}
    >
      <div className="qaladesk-header-brand">
        <span aria-hidden="true" className="qaladesk-header-mark">J</span>
        <span className="qaladesk-header-copy">
          <span className="qaladesk-close-title">Chat with The Journal</span>
          <span className="qaladesk-header-status">Editorial support · Online</span>
        </span>
      </div>
      <div className="qaladesk-header-actions">
        <button
          aria-label={expanded ? 'Minimize chat' : 'Expand chat'}
          aria-pressed={expanded}
          className="qaladesk-header-button qaladesk-expand-button"
          onClick={() => setExpanded((value) => !value)}
          type="button"
        >
          {expanded ? (
            <Minimize2 aria-hidden="true" size={18} />
          ) : (
            <Maximize2 aria-hidden="true" size={18} />
          )}
        </button>
        <button
          aria-label="Close chat"
          className="qaladesk-close-button"
          onClick={handleClose}
          type="button"
        >
          <X aria-hidden="true" size={20} />
        </button>
      </div>
    </div>
  )
}

export default QalaDeskWidget
