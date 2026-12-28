import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { getJson, putJson } from '../auth/apiClient'
import { useAuth } from '../auth/useAuth'

export interface CartItem {
  productId: number
  variantId?: number | null
  slug?: string
  name: string
  variantName?: string
  price: number
  imageUrl?: string
  quantity: number
  stock?: number | null
  pickupEnabled?: boolean
  deliveryEnabled?: boolean
}

interface CartContextValue {
  items: CartItem[]
  itemCount: number
  subtotal: number
  drawerOpen: boolean
  toast: string
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => void
  updateQuantity: (productId: number, variantId: number | null | undefined, quantity: number) => void
  removeItem: (productId: number, variantId: number | null | undefined) => void
  replaceItems: (items: CartItem[]) => void
  clearCart: () => void
  openDrawer: () => void
  closeDrawer: () => void
  dismissToast: () => void
}

const STORAGE_KEY = 'journal-cart-v1'

function readStoredCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((entry): entry is CartItem =>
        Boolean(entry)
        && typeof entry === 'object'
        && typeof (entry as CartItem).productId === 'number'
        && typeof (entry as CartItem).name === 'string'
        && Number.isFinite(Number((entry as CartItem).price))
        && Number((entry as CartItem).quantity) >= 1,
      )
      .map((entry) => ({ ...entry, price: Number(entry.price), quantity: Math.floor(entry.quantity) }))
  } catch {
    return []
  }
}

function persistCart(items: CartItem[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  } catch {
    // Storage may be full or blocked; the cart still works for this page view.
  }
}

export const CartContext = createContext<CartContextValue>({
  items: [],
  itemCount: 0,
  subtotal: 0,
  drawerOpen: false,
  toast: '',
  addItem: () => {},
  updateQuantity: () => {},
  removeItem: () => {},
  replaceItems: () => {},
  clearCart: () => {},
  openDrawer: () => {},
  closeDrawer: () => {},
  dismissToast: () => {},
})

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => readStoredCart())
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [toast, setToast] = useState('')

  useEffect(() => {
    persistCart(items)
  }, [items])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const addItem = useCallback((item: Omit<CartItem, 'quantity'>, quantity = 1) => {
    setItems((current) => {
      const index = current.findIndex(
        (row) => row.productId === item.productId && (row.variantId ?? null) === (item.variantId ?? null),
      )
      if (index >= 0) {
        const next = [...current]
        const existing = next[index]
        next[index] = {
          ...existing,
          ...item,
          quantity: Math.min(20, existing.quantity + quantity),
        }
        return next
      }
      return [...current, { ...item, quantity: Math.min(20, Math.max(1, quantity)) }]
    })
    setToast(`${item.name} added to cart`)
  }, [])

  const updateQuantity = useCallback(
    (productId: number, variantId: number | null | undefined, quantity: number) => {
      setItems((current) =>
        current
          .map((row) =>
            row.productId === productId && (row.variantId ?? null) === (variantId ?? null)
              ? { ...row, quantity: Math.min(20, Math.max(0, Math.floor(quantity))) }
              : row,
          )
          .filter((row) => row.quantity > 0),
      )
    },
    [],
  )

  const removeItem = useCallback((productId: number, variantId: number | null | undefined) => {
    setItems((current) =>
      current.filter(
        (row) => !(row.productId === productId && (row.variantId ?? null) === (variantId ?? null)),
      ),
    )
  }, [])

  const replaceItems = useCallback((next: CartItem[]) => setItems(next), [])
  const clearCart = useCallback(() => setItems([]), [])
  const openDrawer = useCallback(() => setDrawerOpen(true), [])
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])
  const dismissToast = useCallback(() => setToast(''), [])

  const value = useMemo<CartContextValue>(() => {
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0)
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0)
    return {
      items,
      itemCount,
      subtotal,
      drawerOpen,
      toast,
      addItem,
      updateQuantity,
      removeItem,
      replaceItems,
      clearCart,
      openDrawer,
      closeDrawer,
      dismissToast,
    }
  }, [items, drawerOpen, toast, addItem, updateQuantity, removeItem, replaceItems, clearCart, openDrawer, closeDrawer, dismissToast])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  return useContext(CartContext)
}

// Merge the browser cart with the signed-in reader's saved cart. Local rows win
// on quantity so a change made just before signing in is not lost.
export function mergeCartItems(local: CartItem[], server: CartItem[]): CartItem[] {
  const merged = [...local]
  for (const row of server) {
    if (!row || typeof row.productId !== 'number' || !row.name) continue
    const exists = merged.some(
      (item) =>
        item.productId === row.productId &&
        (item.variantId ?? null) === (row.variantId ?? null),
    )
    if (!exists) {
      merged.push({
        ...row,
        price: Number(row.price) || 0,
        quantity: Math.min(20, Math.max(1, Math.floor(Number(row.quantity) || 1))),
      })
    }
  }
  return merged
}

// Mounted inside the auth provider: loads the saved cart on sign-in, merges it
// with the browser cart, then saves changes so the cart follows the reader.
export function CartSync() {
  const { user } = useAuth()
  const { items, replaceItems } = useCart()
  const itemsRef = useRef(items)
  const syncedForRef = useRef<number | null>(null)
  itemsRef.current = items

  useEffect(() => {
    let active = true
    if (!user) {
      syncedForRef.current = null
      return
    }
    syncedForRef.current = null
    getJson<{ items: CartItem[] }>('/shop/me/cart/')
      .then((data) => {
        if (!active) return
        const merged = mergeCartItems(itemsRef.current, Array.isArray(data.items) ? data.items : [])
        replaceItems(merged)
        syncedForRef.current = user.id
        return putJson('/shop/me/cart/', { items: merged })
      })
      .catch(() => {
        // Offline or signed out mid-flight: keep the browser cart working.
        if (active) syncedForRef.current = user.id
      })
    return () => {
      active = false
    }
  }, [user, replaceItems])

  useEffect(() => {
    if (!user || syncedForRef.current !== user.id) return
    const timer = window.setTimeout(() => {
      putJson('/shop/me/cart/', { items }).catch(() => {
        // Saving is best effort; the browser cart is the source of truth here.
      })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [items, user])

  return null
}
