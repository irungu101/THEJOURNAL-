import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from './useAuth'

export function RequireUsername({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (user?.needsUsernameConfirmation) {
    return <Navigate replace to="/choose-username" />
  }
  return <>{children}</>
}
