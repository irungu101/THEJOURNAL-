import { useEffect, useState } from 'react'

type NoticeKind = 'waking' | 'busy' | null

function WakingNotice() {
  const [notice, setNotice] = useState<NoticeKind>(null)
  const [noticeMessage, setNoticeMessage] = useState('')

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
    let noticeTimer: ReturnType<typeof setTimeout> | undefined
    function handleNotice(event: Event) {
      const detail = String((event as CustomEvent<string>).detail || '')
      if (!detail) return
      setNoticeMessage(detail)
      if (noticeTimer) clearTimeout(noticeTimer)
      noticeTimer = setTimeout(() => setNoticeMessage(''), 8000)
    }
    window.addEventListener('api-waking', handleWaking)
    window.addEventListener('api-busy', handleBusy)
    window.addEventListener('api-notice', handleNotice)
    return () => {
      if (noticeTimer) clearTimeout(noticeTimer)
      window.removeEventListener('api-waking', handleWaking)
      window.removeEventListener('api-busy', handleBusy)
      window.removeEventListener('api-notice', handleNotice)
    }
  }, [])

  if (!notice && !noticeMessage) return null

  return (
    <div aria-live="polite" className="waking-notice" role="status">
      {noticeMessage ||
        (notice === 'busy'
          ? 'The service is busy right now. Please wait a moment. We will try again.'
          : 'Waking things up, this can take up to a minute… We will retry automatically.')}
    </div>
  )
}

export default WakingNotice
