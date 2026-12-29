import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { rememberLoginIntent } from './postLoginRedirect'
import { getAuthPath } from './returnPath'
import { useAuth } from './useAuth'

function RequireAuth() {
  const { authError, isLoading, retrySession, user } = useAuth()
  const { hash, pathname, search } = useLocation()
  const returnTo = `${pathname}${search}${hash}`

  useEffect(() => {
    if (!isLoading && !user && !authError) {
      rememberLoginIntent(returnTo, 'protected')
    }
  }, [authError, isLoading, returnTo, user])

  if (isLoading && !user) {
    return <p className="account-intro" role="status">Checking your reader session…</p>
  }

  if (!user && authError) {
    return (
      <div className="account-intro" role="status">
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

  return <Outlet />
}

export default RequireAuth
