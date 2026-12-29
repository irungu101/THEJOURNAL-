import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { rememberLoginIntent } from './postLoginRedirect'
import { getAuthPath } from './returnPath'
import { useAuth } from './useAuth'

function RequireStudioManager() {
  const { authError, isLoading, retrySession, user } = useAuth()
  const { hash, pathname, search } = useLocation()
  const returnTo = `${pathname}${search}${hash}`

  useEffect(() => {
    if (!isLoading && !user && !authError) {
      rememberLoginIntent(returnTo, 'studio')
    }
  }, [authError, isLoading, returnTo, user])

  if (isLoading && !user) {
    return (
      <div className="studio-auth-status" role="status">
        Checking your Studio access…
      </div>
    )
  }

  if (!user && authError) {
    return (
      <div className="studio-auth-status" role="status">
        <p>{authError}</p>
        <button onClick={() => void retrySession()} type="button">
          Try again
        </button>
      </div>
    )
  }

  if (!user) {
    return (
      <Navigate replace to={getAuthPath('/login', returnTo)} />
    )
  }

  if (user.isPublicationManager !== true) {
    return <Navigate replace to="/" />
  }

  return <Outlet />
}

export default RequireStudioManager
