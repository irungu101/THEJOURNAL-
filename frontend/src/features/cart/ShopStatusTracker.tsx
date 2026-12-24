import { Check } from 'lucide-react'
import type { ShopOrder } from './shopApi'

type StepKey = 'received' | 'confirmed' | 'ready' | 'completed'

function stepStates(order: ShopOrder): Record<StepKey, boolean> {
  const status = order.status
  const paid = !['PENDING', 'CANCELLED'].includes(status)
  const completed = ['COLLECTED', 'DELIVERED'].includes(status)
  return {
    received: paid,
    confirmed: ['CONFIRMED', 'READY', 'OUT_FOR_DELIVERY'].includes(status) || completed,
    ready: ['READY', 'OUT_FOR_DELIVERY'].includes(status) || completed,
    completed,
  }
}

export function ShopStatusTracker({ order }: { order: ShopOrder }) {
  const states = stepStates(order)
  const isDelivery = order.fulfilment_method === 'DELIVERY'
  const readyLabel = isDelivery
    ? order.delivery_area_name
      ? `Out for delivery (${order.delivery_area_name})`
      : 'Out for delivery'
    : order.pickup_point_name
      ? `Ready at ${order.pickup_point_name}`
      : 'Ready for pickup'
  const steps: Array<{ key: StepKey; label: string; hint: string }> = [
    { key: 'received', label: 'Received', hint: 'Order and payment received' },
    { key: 'confirmed', label: 'Confirmed', hint: 'The publication has confirmed it' },
    { key: 'ready', label: 'Ready', hint: readyLabel },
    { key: 'completed', label: 'Completed', hint: isDelivery ? 'Delivered' : 'Collected' },
  ]
  const currentIndex = (['completed', 'ready', 'confirmed', 'received'] as StepKey[]).find(
    (key) => states[key],
  )
  return (
    <ol aria-label="Order progress" className="shop-tracker">
      {steps.map((step) => {
        const done = states[step.key]
        const current = step.key === currentIndex
        return (
          <li
            aria-current={current ? 'step' : undefined}
            className={`shop-tracker-step${done ? ' is-done' : ''}${current ? ' is-current' : ''}`}
            key={step.key}
          >
            <span aria-hidden="true" className="shop-tracker-dot">
              {done ? <Check size={14} /> : null}
            </span>
            <span className="shop-tracker-copy">
              <strong>{step.label}</strong>
              <small>{step.hint}</small>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export default ShopStatusTracker
