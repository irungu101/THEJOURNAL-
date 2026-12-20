const routeLoaders: Record<string, () => Promise<unknown>> = {
  '/': () => import('../pages/HomePage'),
  '/articles': () => import('../pages/ArticlesPage'),
  '/events': () => import('../pages/EventsPage'),
  '/products': () => import('../pages/ProductsPage'),
  '/cart': () => import('../pages/CartPage'),
  '/checkout': () => import('../pages/CheckoutPage'),
  '/offers': () => import('../pages/OffersPage'),
  '/about': () => import('../pages/AboutPage'),
  '/community': () => import('../pages/CommunityPage'),
  '/membership': () => import('../pages/MembershipPage'),
  '/account': () => import('../pages/ReaderAccountPage'),
  '/login': () => import('../pages/ReaderAuthPage'),
  '/studio': () => import('../pages/StudioDashboardPage'),
  '/studio/articles': () => import('../pages/StudioArticlesPage'),
  '/studio/memberships': () => import('../pages/StudioMembershipsPage'),
  '/studio/transactions': () => import('../pages/StudioTransactionsPage'),
  '/studio/finance': () => import('../pages/StudioFinancePage'),
  '/studio/readers': () => import('../pages/StudioReadersPage'),
  '/studio/community': () => import('../pages/StudioCommunityPage'),
  '/studio/events': () => import('../pages/StudioEventsPage'),
  '/studio/products': () => import('../pages/StudioProductsPage'),
  '/studio/promotions': () => import('../pages/StudioPromotionsPage'),
}

const requested = new Set<string>()

export function prefetchRoute(path: string): void {
  const key = path.split(/[?#]/)[0]
  if (requested.has(key)) return
  const loader = routeLoaders[key]
  if (!loader) return
  requested.add(key)
  void loader().catch(() => {
    requested.delete(key)
  })
}

type IdleHandle = number

export function installIdlePrefetch(
  paths: string[] = ['/articles', '/events', '/products', '/membership', '/community'],
): () => void {
  if (typeof window === 'undefined') return () => {}
  let cancelled = false
  const run = () => {
    if (cancelled) return
    paths.forEach((path) => prefetchRoute(path))
  }
  let timeoutId: number | undefined
  let idleId: IdleHandle | undefined
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => IdleHandle
    cancelIdleCallback?: (id: IdleHandle) => void
  }
  if (typeof w.requestIdleCallback === 'function') {
    idleId = w.requestIdleCallback(run, { timeout: 2000 })
  } else {
    timeoutId = window.setTimeout(run, 1200)
  }
  return () => {
    cancelled = true
    if (idleId !== undefined && typeof w.cancelIdleCallback === 'function') {
      w.cancelIdleCallback(idleId)
    }
    if (timeoutId !== undefined) window.clearTimeout(timeoutId)
  }
}
