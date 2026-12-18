import { useEffect } from 'react'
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

const originalDisplays = new WeakMap<
  HTMLElement,
  { value: string; priority: string }
>()

let publicLayoutActive = false
let mobileNavigationOpen = false
let originalBodyOverflow: string | null = null

function updateWidgetVisibility() {
  const isVisible = publicLayoutActive && !mobileNavigationOpen
  const chatPanel = document.getElementById('QALADESK-iframe-container')

  if (!isVisible && document.body.style.overflow === 'hidden') {
    document.body.style.overflow = originalBodyOverflow ?? ''
  } else if (
    isVisible
    && window.innerWidth <= 480
    && chatPanel?.classList.contains('open')
  ) {
    document.body.style.overflow = 'hidden'
  }

  const alwaysHidden = new Set([
    'QALADESK-bubble',
    'QALADESK-pulse',
    'QALADESK-pulse2',
    'QALADESK-dot',
    'QALADESK-tip',
  ])

  for (const id of QALADESK_ELEMENT_IDS) {
    const element = document.getElementById(id)
    if (!element) continue

    if (alwaysHidden.has(id)) {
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

function QalaDeskWidget() {
  const { pathname } = useLocation()
  const isPrivateWorkflow = [
    '/account',
    '/article-payment/return',
    '/event-payment/return',
    '/forgot-password',
    '/login',
    '/membership/payment/return',
    '/product-payment/return',
    '/register',
  ].includes(pathname)

  useEffect(() => {
    publicLayoutActive = !isPrivateWorkflow
    if (originalBodyOverflow === null) {
      originalBodyOverflow = document.body.style.overflow
    }

    if (isPrivateWorkflow) {
      mobileNavigationOpen = false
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

    return () => {
      navigationObserver?.disconnect()
      publicLayoutActive = false
      mobileNavigationOpen = false
      updateWidgetVisibility()
    }
  }, [isPrivateWorkflow])

  return null
}

export default QalaDeskWidget
