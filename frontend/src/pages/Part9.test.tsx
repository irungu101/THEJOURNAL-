import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShopStatusTracker } from '../features/cart/ShopStatusTracker'
import { shopApi } from '../features/cart/shopApi'
import type { ShopOrder } from '../features/cart/shopApi'
import StudioCollectOrderPage from './StudioCollectOrderPage'

const baseOrder: ShopOrder = {
  id: 12,
  order_number: 'JNL-2026-0012',
  status: 'READY',
  status_display: 'Ready for pickup',
  fulfilment_method: 'COLLECTION',
  fulfilment_method_display: 'Pick up',
  customer_name: 'Jane Wanjiku',
  phone: '+254712345678',
  email: 'jane@example.com',
  note: '',
  delivery_address: '',
  delivery_city: '',
  delivery_region: '',
  pickup_point_name: 'Nairobi CBD',
  pickup_point_address: 'Kenyatta Avenue',
  pickup_point_hours: 'Mon–Fri, 9–5',
  delivery_area_name: '',
  delivery_area_fee: null,
  subtotal: '1500.00',
  delivery_fee: '0.00',
  total: '1500.00',
  currency: 'KES',
  payment_reference: 'PAY-1',
  collection_code: 'ABCD1234',
  status_note: '',
  owner_note: '',
  paid_at: '2026-12-01T10:00:00Z',
  confirmed_at: '2026-12-01T10:05:00Z',
  created_at: '2026-12-01T09:59:00Z',
  items: [
    {
      id: 1,
      product: 3,
      product_name: 'Printed book',
      variant: null,
      variant_name: '',
      sku: 'BOOK-1',
      unit_price: '1500.00',
      quantity: 1,
      line_total: '1500.00',
      image_url: '',
    },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 9: shop pickup flow', () => {
  it('shows the four-step tracker with the snapshot pickup point', () => {
    render(<ShopStatusTracker order={baseOrder} />)
    expect(screen.getByText('Received')).toBeInTheDocument()
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.getByText('Ready at Nairobi CBD')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    const steps = screen.getAllByRole('listitem')
    expect(steps[2]).toHaveClass('is-current')
  })

  it('looks up an order by collection code and confirms handover', async () => {
    const lookup = vi
      .spyOn(shopApi, 'lookupCollectOrder')
      .mockResolvedValue(baseOrder)
    const collect = vi
      .spyOn(shopApi, 'collectOrder')
      .mockResolvedValue({
        ...baseOrder,
        status: 'COLLECTED',
        status_display: 'Collected',
      })

    render(
      <MemoryRouter>
        <StudioCollectOrderPage />
      </MemoryRouter>,
    )

    fireEvent.change(screen.getByLabelText('Collection code or order number'), {
      target: { value: 'ABCD1234' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Find order/ }))
    await waitFor(() => expect(lookup).toHaveBeenCalledWith('ABCD1234'))
    expect(await screen.findByText('Nairobi CBD · Kenyatta Avenue · Mon–Fri, 9–5')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm collected' }))
    await waitFor(() => expect(collect).toHaveBeenCalledWith('ABCD1234'))
    expect(
      await screen.findByText('Order JNL-2026-0012 marked as collected.'),
    ).toBeInTheDocument()
  })
})
