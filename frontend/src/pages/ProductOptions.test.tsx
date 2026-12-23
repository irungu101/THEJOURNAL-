import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shopApi } from '../features/cart/shopApi'
import { productApi } from '../features/products/productApi'
import type { CreatorProduct } from '../features/products/productTypes'
import StudioProductFormPage from './StudioProductFormPage'

const baseProduct: CreatorProduct = {
  id: 8,
  name: 'Existing shirt',
  slug: 'existing-shirt',
  shortDescription: '',
  fullDescription: '',
  productType: 'PHYSICAL',
  coverImageUrl: '',
  price: '1500',
  currency: 'KES',
  sku: '',
  availability: 'AVAILABLE',
  status: 'DRAFT',
  isFeatured: false,
  publishedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}

function renderForm(entry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/studio/products/new" element={<StudioProductFormPage />} />
          <Route path="/studio/products/:id/edit" element={<StudioProductFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Product options editor', () => {
  it('creates a product with an option, stock and price difference', async () => {
    vi.spyOn(shopApi, 'getPickupPoints').mockResolvedValue([])
    const createProduct = vi
      .spyOn(productApi, 'createProduct')
      .mockResolvedValue({ ...baseProduct, id: 20 })

    renderForm('/studio/products/new')
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Studio shirt' } })
    fireEvent.change(screen.getByLabelText(/^Price/), { target: { value: '1500' } })
    fireEvent.change(screen.getByLabelText(/^Currency/), { target: { value: 'KES' } })
    fireEvent.click(screen.getByRole('button', { name: /Add option/i }))
    fireEvent.change(screen.getByLabelText('Option 1 name'), { target: { value: 'Size' } })
    fireEvent.change(screen.getByLabelText('Option 1 value'), { target: { value: 'M' } })
    fireEvent.change(screen.getByLabelText('Option 1 stock'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Option 1 price difference'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    await waitFor(() => expect(createProduct).toHaveBeenCalledOnce())
    expect(createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Studio shirt',
        price: '1500.00',
        variants: [
          {
            name: 'Size',
            value: 'M',
            sku: '',
            priceOverride: '1600.00',
            stockQuantity: 5,
            isActive: true,
          },
        ],
      }),
    )
  })

  it('loads existing options, edits and removes them on save', async () => {
    vi.spyOn(shopApi, 'getPickupPoints').mockResolvedValue([])
    vi.spyOn(productApi, 'getCreatorProduct').mockResolvedValue({
      ...baseProduct,
      variants: [
        { name: 'Size', value: 'M', sku: '', priceOverride: '1600.00', stockQuantity: 4, isActive: true },
        { name: 'Size', value: 'L', sku: '', priceOverride: null, stockQuantity: null, isActive: true },
      ],
    })
    const updateProduct = vi
      .spyOn(productApi, 'updateProduct')
      .mockResolvedValue({ ...baseProduct })

    const { unmount } = renderForm('/studio/products/8/edit')
    expect(await screen.findByDisplayValue('M')).toBeInTheDocument()
    expect(screen.getByLabelText('Option 1 price difference')).toHaveValue('100')
    expect(screen.getByLabelText('Option 2 value')).toHaveValue('L')
    fireEvent.click(screen.getByRole('button', { name: 'Remove option 2' }))
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(updateProduct).toHaveBeenCalledOnce())
    expect(updateProduct).toHaveBeenCalledWith(
      8,
      expect.objectContaining({
        variants: [
          {
            name: 'Size',
            value: 'M',
            sku: '',
            priceOverride: '1600.00',
            stockQuantity: 4,
            isActive: true,
          },
        ],
      }),
    )
    unmount()

    updateProduct.mockClear()
    const second = renderForm('/studio/products/8/edit')
    expect(await screen.findByDisplayValue('M')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove option 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove option 1' }))
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(updateProduct).toHaveBeenCalledOnce())
    expect(updateProduct).toHaveBeenCalledWith(8, expect.objectContaining({ variants: [] }))
    second.unmount()
  })
})
