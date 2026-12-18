import { useEffect, useState } from 'react'

function WakingNotice() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    function handleWaking(event: Event) {
      const detail = (event as CustomEvent<boolean>).detail
      setVisible(Boolean(detail))
    }
    window.addEventListener('api-waking', handleWaking)
    return () => window.removeEventListener('api-waking', handleWaking)
  }, [])

  if (!visible) return null

  return (
    <div aria-live="polite" className="waking-notice" role="status">
      Waking things up, this can take up to a minute… We will retry automatically.
    </div>
  )
}

export default WakingNotice
