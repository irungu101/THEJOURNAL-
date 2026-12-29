import { useLayoutEffect, useRef } from 'react'
import { abortRequestsForOtherRoutes } from '../../features/auth/apiClient'
import { useLocation, useNavigationType } from 'react-router-dom'

interface ScrollPosition {
  left: number
  top: number
}

const STORAGE_PREFIX = 'journal-scroll-position:'
const scrollPositions = new Map<string, ScrollPosition>()
let sessionStorageAvailable = true
let storageErrorReported = false

function reportStorageError(error: unknown) {
  sessionStorageAvailable = false
  if (storageErrorReported) return
  storageErrorReported = true
  console.error('Page scroll positions could not be saved or restored.', error)
}

function getStoredPosition(key: string): ScrollPosition | undefined {
  const cached = scrollPositions.get(key)
  if (cached) return cached
  if (!sessionStorageAvailable) return undefined

  try {
    const stored = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`)
    if (!stored) return undefined

    const [left, top] = stored.split(',').map(Number)
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`)
      return undefined
    }

    const position = { left, top }
    scrollPositions.set(key, position)
    return position
  } catch (error) {
    reportStorageError(error)
    return undefined
  }
}

function savePosition(key: string, position: ScrollPosition) {
  scrollPositions.set(key, position)
  if (!sessionStorageAvailable) return

  try {
    sessionStorage.setItem(
      `${STORAGE_PREFIX}${key}`,
      `${position.left},${position.top}`,
    )
  } catch (error) {
    reportStorageError(error)
  }
}

function clearPosition(key: string) {
  scrollPositions.delete(key)
  if (!sessionStorageAvailable) return

  try {
    sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`)
  } catch (error) {
    reportStorageError(error)
  }
}

function getHashTarget(hash: string): HTMLElement | null {
  if (!hash || hash === '#') return null

  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)))
  } catch {
    return null
  }
}

function scrollToTop() {
  window.scrollTo({ left: 0, top: 0, behavior: 'instant' })
}

function scrollToPosition(position: ScrollPosition) {
  window.scrollTo({
    left: position.left,
    top: position.top,
    behavior: 'instant',
  })
}

function RouteScrollManager() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const activeKeyRef = useRef<string | null>(null)

  useLayoutEffect(() => {
    abortRequestsForOtherRoutes(location.pathname)
    const previousKey = activeKeyRef.current
    if (previousKey) {
      savePosition(previousKey, {
        left: window.scrollX,
        top: window.scrollY,
      })
    } else {
      clearPosition(location.key)
    }
    activeKeyRef.current = location.key

    const hashTarget = getHashTarget(location.hash)
    if (hashTarget) {
      hashTarget.scrollIntoView({ behavior: 'instant' })
      return
    }

    if (previousKey && navigationType === 'POP') {
      const position = getStoredPosition(location.key)
      if (position) {
        scrollToPosition(position)
        return
      }
    }

    scrollToTop()
  }, [location.hash, location.key, location.pathname, navigationType])

  useLayoutEffect(() => {
    if (!location.hash || getHashTarget(location.hash)) return

    const observer = new MutationObserver(() => {
      const target = getHashTarget(location.hash)
      if (!target) return
      observer.disconnect()
      target.scrollIntoView({ behavior: 'instant' })
    })
    observer.observe(document.body, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
    }
  }, [location.hash, location.key])

  useLayoutEffect(() => {
    const originalScrollRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'

    return () => {
      window.history.scrollRestoration = originalScrollRestoration
    }
  }, [])

  useLayoutEffect(() => {
    const saveCurrentPosition = () => {
      const key = activeKeyRef.current
      if (!key) return
      scrollPositions.set(key, {
        left: window.scrollX,
        top: window.scrollY,
      })
    }
    const persistCurrentPosition = () => {
      const key = activeKeyRef.current
      if (!key) return
      savePosition(key, {
        left: window.scrollX,
        top: window.scrollY,
      })
    }

    window.addEventListener('scroll', saveCurrentPosition, { passive: true })
    window.addEventListener('pagehide', persistCurrentPosition)

    return () => {
      persistCurrentPosition()
      window.removeEventListener('scroll', saveCurrentPosition)
      window.removeEventListener('pagehide', persistCurrentPosition)
    }
  }, [])

  return null
}

export default RouteScrollManager
