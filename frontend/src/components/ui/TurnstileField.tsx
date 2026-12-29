import { useEffect, useRef } from 'react'

declare global {
  interface Window {
    turnstile?: {
      render: (
        element: HTMLElement,
        options: {
          sitekey: string
          callback?: (token: string) => void
          'expired-callback'?: () => void
          'error-callback'?: () => void
        },
      ) => string
      remove?: (widgetId: string) => void
    }
  }
}

const SCRIPT_ID = 'cloudflare-turnstile-script'
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface TurnstileFieldProps {
  siteKey?: string
  onToken: (token: string) => void
}

/**
 * Shows Cloudflare Turnstile only when the server provides a site key.
 * When Turnstile is not configured, this renders nothing.
 */
function TurnstileField({ siteKey = '', onToken }: TurnstileFieldProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken

  useEffect(() => {
    if (!siteKey) return
    let active = true
    let widgetId = ''

    function renderWidget() {
      if (!active || !containerRef.current || !window.turnstile) return
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        callback: (token) => onTokenRef.current(token),
        'expired-callback': () => onTokenRef.current(''),
        'error-callback': () => onTokenRef.current(''),
      })
    }

    if (window.turnstile) {
      renderWidget()
    } else {
      let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null
      if (!script) {
        script = document.createElement('script')
        script.id = SCRIPT_ID
        script.src = SCRIPT_SRC
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', renderWidget)
    }

    return () => {
      active = false
      onTokenRef.current('')
      if (widgetId && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId)
        } catch {
          // Widget already removed.
        }
      }
      const script = document.getElementById(SCRIPT_ID)
      script?.removeEventListener('load', renderWidget)
    }
  }, [siteKey])

  if (!siteKey) return null
  return (
    <div
      aria-label="Security check"
      className="turnstile-field"
      data-sitekey={siteKey}
      ref={containerRef}
    />
  )
}

export default TurnstileField
