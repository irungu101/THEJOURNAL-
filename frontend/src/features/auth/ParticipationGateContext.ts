import { createContext, useContext } from 'react'

export interface ParticipationGateContextValue {
  requireLogin: (returnTo?: string) => void
}

export const ParticipationGateContext =
  createContext<ParticipationGateContextValue | null>(null)

export function useParticipationGate() {
  const context = useContext(ParticipationGateContext)
  if (!context) {
    throw new Error(
      'useParticipationGate must be used within ParticipationGateProvider.',
    )
  }
  return context
}
