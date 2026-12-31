import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shopApi } from '../features/cart/shopApi'
import type { PublicShopSettings, ShopOrder } from '../features/cart/shopApi'
import OrderReceiptPage from './OrderReceiptPage'

const order: ShopOrder = {
  id: 1,
  order_number: 'ORD-1001',
  status: 'READY',
  status_display: 'Ready for pickup',
  fulfilment_method: 'COLLECTION',
  fulfilment_method_display: 'Collection',
  customer_name: 'Reader',
  phone: '0700000000',
  email: 'reader@example.test',
  note: '',
  delivery_address: '',
  delivery_city: '',
  delivery_region: '',
  pickup_point_name: 'Westlands',
  pickup_point_address: 'Market Street',
  pickup_point_hours: 'Mon to Sat, 9am to 6pm',
  pickup_point_phone: '0700000001',
  delivery_area_name: '',
  delivery_area_estimated_time: '',
  delivery_area_fee: null,
  subtotal: '1200.00',
  delivery_fee: '0.00',
  total: '1200.00',
  currency: 'KES',
  payment_reference: 'PAY-ORDER-1',
  collection_code: 'KH7MQ2P9XR',
  short_code: 'KH7MQ2P9XR',
  short_code_display: 'KH7MQ-2P9XR',
  status_note: '',
  owner_note: '',
  paid_at: '2026-12-20T09:00:00Z',
  confirmed_at: '2026-12-20T09:05:00Z',
  created_at: '2026-12-20T09:00:00Z',
  items: [
    {
      id: 1,
      product: 1,
      variant: null,
      product_name: 'Notebook',
      variant_name: '',
      sku: 'NB-1',
      unit_price: '1200.00',
      quantity: 1,
      line_total: '1200.00',
      image_url: '',
    },
  ],
} as ShopOrder

function mockOrder() {
  vi.spyOn(shopApi, 'getOrder').mockResolvedValue(order)
  vi.spyOn(shopApi, 'getPublicSettings').mockResolvedValue({
    confirmation_time_message: 'within 1 to 2 hours',
  } as PublicShopSettings)
}

function renderReceipt() {
  return render(
    <MemoryRouter initialEntries={['/orders/1']}>
      <Routes>
        <Route element={<OrderReceiptPage />} path="/orders/:orderId" />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 2 pass actions on the order confirmation page', () => {
  it('shows one primary Show pass button, one Download dropdown, and no Print receipt button', async () => {
    mockOrder()
    renderReceipt()

    expect(await screen.findByRole('heading', { name: /We received your payment/i })).toBeInTheDocument()
    const primary = screen.getAllByRole('button', { name: 'Show pass' })
    expect(primary).toHaveLength(1)
    expect(primary[0]).toHaveClass('button-primary')
    expect(screen.queryByRole('button', { name: /Print receipt/i })).not.toBeInTheDocument()

    const downloadTriggers = screen.getAllByRole('button', { name: /Download/i })
    expect(downloadTriggers).toHaveLength(1)
    await userEvent.click(downloadTriggers[0])
    expect(screen.getByRole('menuitem', { name: 'Pass (PDF)' })).toHaveAttribute(
      'href',
      '/api/v1/orders/1/pass-pdf/',
    )
    expect(screen.getByRole('menuitem', { name: 'Receipt (PDF)' })).toHaveAttribute(
      'href',
      '/api/v1/receipts/PAY-ORDER-1/pdf/',
    )
  })

  it('shows the grouped short code with Copy code and copies it', async () => {
    mockOrder()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    renderReceipt()

    expect(await screen.findByText('KH7MQ-2P9XR')).toBeInTheDocument()
    const copy = screen.getByRole('button', { name: 'Copy code' })
    await userEvent.click(copy)
    expect(writeText).toHaveBeenCalledWith('KH7MQ-2P9XR')
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('Download menu is keyboard operable and Escape closes it', async () => {
    mockOrder()
    renderReceipt()

    const trigger = await screen.findByRole('button', { name: /Download/i })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    const menu = screen.getByRole('menu', { name: 'Download' })
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(2)
    expect(screen.getByRole('menuitem', { name: 'Pass (PDF)' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Receipt (PDF)' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu', { name: 'Download' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
