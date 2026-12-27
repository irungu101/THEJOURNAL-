import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { PropsWithChildren } from 'react'
import { clearAuthenticatedQueries } from '../../lib/queryClient'
import { ApiError, setUnauthorizedHandler } from './apiClient'
import { authApi } from './authApi'
import { AuthContext } from './auth-context'
import type {
  AuthUser,
  LoginCredentials,
  RegistrationDetails,
} from './authTypes'

const SESSION_REVALIDATE_INTERVAL_MS = 60_000

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const userRef = useRef<AuthUser | null>(null)
  const requestVersionRef = useRef(0)
  const authMutationQueueRef = useRef(Promise.resolve())
  const isMountedRef = useRef(false)
  const logoutInProgressRef = useRef(false)
  const lastSessionCheckRef = useRef(0)

  const applyUser = useCallback(
    (profile: AuthUser | null, clearQueries = false) => {
      if (
        clearQueries
        || profile === null
        || userRef.current?.id !== profile.id
      ) {
        clearAuthenticatedQueries()
      }
      userRef.current = profile
      setUser(profile)
    },
    [],
  )

  const runAuthMutation = useCallback(
    async (operation: () => Promise<void>) => {
      const previousMutation = authMutationQueueRef.current
      let releaseMutation!: () => void
      authMutationQueueRef.current = new Promise<void>((resolve) => {
        releaseMutation = resolve
      })

      await previousMutation
      try {
        await operation()
      } finally {
        releaseMutation()
      }
    },
    [],
  )

  const checkSession = useCallback(async (requestVersion: number, silent = false) => {
    try {
      const profile = await authApi.getCurrentUser()
      if (
        !isMountedRef.current
        || requestVersion !== requestVersionRef.current
      ) {
        return
      }
      lastSessionCheckRef.current = Date.now()
      applyUser(profile)
      setAuthError(null)
    } catch (error: unknown) {
      if (
        !isMountedRef.current
        || requestVersion !== requestVersionRef.current
      ) {
        return
      }
      // Transient failures must not destroy an existing session.
      if (!silent) {
        setAuthError(
          error instanceof ApiError
            ? error.message
            : 'Your reader session could not be verified.',
        )
      }
    } finally {
      if (
        isMountedRef.current
        && requestVersion === requestVersionRef.current
      ) {
        setIsLoading(false)
      }
    }
  }, [applyUser])

  const retrySession = useCallback(
    () => {
      const requestVersion = ++requestVersionRef.current
      setIsLoading(true)
      setAuthError(null)
      return checkSession(requestVersion)
    },
    [checkSession],
  )

  useEffect(() => {
    isMountedRef.current = true
    const requestVersion = ++requestVersionRef.current
    void checkSession(requestVersion)

    return () => {
      isMountedRef.current = false
      requestVersionRef.current += 1
    }
  }, [checkSession])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (!isMountedRef.current) return
      if (logoutInProgressRef.current) return
      if (!userRef.current) return
      requestVersionRef.current += 1
      applyUser(null, true)
      setAuthError(null)
      setIsLoading(false)
    })
    return () => setUnauthorizedHandler(null)
  }, [applyUser])

  useEffect(() => {
    if (typeof window === 'undefined') return

    function revalidateIfStale(force = false) {
      if (logoutInProgressRef.current) return
      const elapsed = Date.now() - lastSessionCheckRef.current
      if (!force && elapsed < SESSION_REVALIDATE_INTERVAL_MS) return
      const requestVersion = ++requestVersionRef.current
      void checkSession(requestVersion, true)
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) revalidateIfStale(true)
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') revalidateIfStale()
    }

    window.addEventListener('pageshow', handlePageShow)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('pageshow', handlePageShow)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [checkSession])

  const login = useCallback(async (credentials: LoginCredentials) => {
    requestVersionRef.current += 1
    await runAuthMutation(async () => {
      const profile = await authApi.login(credentials)
      if (!isMountedRef.current) return
      applyUser(profile, true)
      lastSessionCheckRef.current = Date.now()
      setIsLoading(false)
      setAuthError(null)
    })
  }, [applyUser, runAuthMutation])

  const register = useCallback(async (details: RegistrationDetails) => {
    requestVersionRef.current += 1
    await runAuthMutation(async () => {
      const profile = await authApi.register(details)
      if (!isMountedRef.current) return
      applyUser(profile, true)
      lastSessionCheckRef.current = Date.now()
      setIsLoading(false)
      setAuthError(null)
    })
  }, [applyUser, runAuthMutation])

  const chooseUsername = useCallback(async (username: string, termsAccepted?: boolean) => {
    requestVersionRef.current += 1
    await runAuthMutation(async () => {
      const profile = await authApi.chooseUsername(username, termsAccepted)
      if (!isMountedRef.current) return
      applyUser(profile, true)
      lastSessionCheckRef.current = Date.now()
      setIsLoading(false)
      setAuthError(null)
    })
  }, [applyUser, runAuthMutation])

  const logout = useCallback(async (onSuccess?: () => void) => {
    if (!userRef.current || logoutInProgressRef.current) return

    logoutInProgressRef.current = true
    requestVersionRef.current += 1

    try {
      await runAuthMutation(async () => {
        try {
          await authApi.logout()
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error
        }
        if (!isMountedRef.current) return
        applyUser(null, true)
        lastSessionCheckRef.current = Date.now()
        setIsLoading(false)
        setAuthError(null)
        onSuccess?.()
      })
    } finally {
      logoutInProgressRef.current = false
    }
  }, [applyUser, runAuthMutation])

  const value = {
    user,
    isLoading,
    authError,
    login,
    register,
    chooseUsername,
    logout,
    retrySession,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
