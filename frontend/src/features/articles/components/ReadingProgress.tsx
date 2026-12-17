import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

interface ReadingProgressProps {
  targetRef: RefObject<HTMLElement | null>
}

function ReadingProgress({ targetRef }: ReadingProgressProps) {
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    let frame = 0

    function updateProgress() {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const target = targetRef.current
        if (!target) return

        const articleTop = window.scrollY + target.getBoundingClientRect().top
        const scrollableHeight = target.offsetHeight - window.innerHeight
        const nextProgress =
          scrollableHeight <= 0
            ? window.scrollY >= articleTop
              ? 100
              : 0
            : ((window.scrollY - articleTop) / scrollableHeight) * 100

        setProgress(Math.max(0, Math.min(100, Math.round(nextProgress))))
      })
    }

    updateProgress()
    window.addEventListener('scroll', updateProgress, { passive: true })
    window.addEventListener('resize', updateProgress)

    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', updateProgress)
      window.removeEventListener('resize', updateProgress)
    }
  }, [targetRef])

  return (
    <div
      aria-label="Article reading progress"
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={progress}
      className="reading-progress"
      role="progressbar"
    >
      <span style={{ transform: `scaleX(${progress / 100})` }} />
    </div>
  )
}

export default ReadingProgress
