import { useEffect, useState } from 'react'

type NoticeKind = 'waking' | 'busy' | null

function WakingNotice() {
  const [notice, setNotice] = useState<NoticeKind>(null)

  useEffect(() => {
    function handleWaking(event: Event) {
      const detail = (event as CustomEvent<boolean>).detail
      if (detail) setNotice('waking')
      else setNotice((current) => (current === 'waking' ? null : current))
    }
    function handleBusy(event: Event) {
      const detail = (event as CustomEvent<boolean>).detail
      if (detail) setNotice('busy')
      else setNotice((current) => (current === 'busy' ? null : current))
    }
    window.addEventListener('api-waking', handleWaking)
    window.addEventListener('api-busy', handleBusy)
    return () => {
      window.removeEventListener('api-waking', handleWaking)
      window.removeEventListener('api-busy', handleBusy)
    }
  }, [])

  if (!notice) return null

  return (
    <div aria-live="polite" className="waking-notice" role="status">
      {notice === 'busy'
        ? 'The service is busy right now. Please wait a moment. We will try again.'
        : 'Waking things up, this can take up to a minute… We will retry automatically.'}
    </div>
  )
}

export default WakingNotice
