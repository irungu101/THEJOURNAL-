import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { getAuthPath } from './returnPath'
import { useAuth } from './useAuth'

function RequireStudioManager() {
  const { authError, isLoading, retrySession, user } = useAuth()
  const { hash, pathname, search } = useLocation()

  if (isLoading && !user) {
    return (
      <main className="studio-auth-status" role="status">
        Checking your Studio access…
      </main>
    )
  }

  if (!user && authError) {
    return (
      <main className="studio-auth-status" role="status">
        <p>{authError}</p>
        <button onClick={() => void retrySession()} type="button">
          Try again
        </button>
      </main>
    )
  }

  if (!user) {
    return (
      <Navigate
        replace
        to={getAuthPath('/login', `${pathname}${search}${hash}`)}
      />
    )
  }

  if (user.isPublicationManager !== true) {
    return <Navigate replace to="/" />
  }

  return <Outlet />
}

export default RequireStudioManager
