import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { membershipApi } from '../memberships/membershipApi'

export interface ReaderAccessState {
  hasActivePass: boolean
  unlockedSlugs: Set<string>
}

const emptyAccess: ReaderAccessState = {
  hasActivePass: false,
  unlockedSlugs: new Set(),
}

export const ReaderAccessContext = createContext<ReaderAccessState>(emptyAccess)

export function ReaderAccessProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [access, setAccess] = useState<ReaderAccessState>(emptyAccess)

  useEffect(() => {
    if (!user || user.role !== 'READER') {
      setAccess(emptyAccess)
      return
    }
    let active = true
    Promise.allSettled([
      membershipApi.getReaderMemberships(1),
      membershipApi.getReaderPurchases(1),
    ]).then(([membershipResult, purchaseResult]) => {
      if (!active) return
      const memberships = membershipResult.status === 'fulfilled'
        ? membershipResult.value.results
        : []
      const purchases = purchaseResult.status === 'fulfilled'
        ? purchaseResult.value.results
        : []
      const now = Date.now()
      const hasActivePass = memberships.some(
        (item) =>
          item.isCurrentlyActive &&
          Boolean(item.periodEnd) &&
          new Date(item.periodEnd as string).getTime() > now,
      )
      const unlockedSlugs = new Set(
        purchases
          .filter(
            (item) =>
              item.status === 'SUCCESSFUL' &&
              (!item.expiresAt || new Date(item.expiresAt).getTime() > now),
          )
          .map((item) => item.articleSlug),
      )
      setAccess({ hasActivePass, unlockedSlugs })
    })
    return () => {
      active = false
    }
  }, [user])

  return (
    <ReaderAccessContext.Provider value={access}>
      {children}
    </ReaderAccessContext.Provider>
  )
}

export function useReaderAccess(): ReaderAccessState {
  return useContext(ReaderAccessContext)
}
