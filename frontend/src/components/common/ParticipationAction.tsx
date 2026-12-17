import { useParticipationGate } from '../../features/auth/ParticipationGateContext'
import type { PropsWithChildren } from 'react'

interface ParticipationActionProps extends PropsWithChildren {
  label: string
  returnTo: string
}

function ParticipationAction({
  children,
  label,
  returnTo,
}: ParticipationActionProps) {
  const { requireLogin } = useParticipationGate()

  return (
    <button
      className="participation-action"
      onClick={() => requireLogin(returnTo)}
      type="button"
    >
      {label}
      {children}
    </button>
  )
}

export default ParticipationAction
