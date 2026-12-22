import { whatsappNumber } from './phone'

export interface OrderContactLinks {
  call: string
  whatsapp: string
  email: string
}

export function buildOrderContactLinks(order: {
  customer_name: string
  phone: string
  email: string
  order_number: string
}): OrderContactLinks {
  const digits = whatsappNumber(order.phone)
  const message = `Hi ${order.customer_name}, this is The Journal about your order ${order.order_number}.`
  return {
    call: `tel:${order.phone || ''}`,
    whatsapp: `https://wa.me/${digits}?text=${encodeURIComponent(message)}`,
    email: `mailto:${order.email || ''}?subject=${encodeURIComponent(
      `Your Journal order ${order.order_number}`,
    )}`,
  }
}
