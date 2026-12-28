import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../features/auth/apiClient'
import { productApi } from '../features/products/productApi'
import type { CreatorProduct } from '../features/products/productTypes'
import StudioProductFormPage from './StudioProductFormPage'

const draftProduct: CreatorProduct = {
  id: 8,
  name: 'Existing product',
  slug: 'existing-product',
  shortDescription: 'Short description.',
  fullDescription: 'Full description.',
  productType: 'PHYSICAL',
  coverImageUrl: '',
  price: '24.50',
  currency: 'USD',
  sku: 'SKU-1',
  availability: 'AVAILABLE',
  status: 'DRAFT',
  isFeatured: false,
  publishedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}

function renderForm(entry: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/studio/products/new" element={<StudioProductFormPage />} />
          <Route
            path="/studio/products/:id/edit"
            element={<StudioProductFormPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('StudioProductFormPage', () => {
  it('validates name, price and currency before creating a product', async () => {
    const createProduct = vi.spyOn(productApi, 'createProduct')
    renderForm('/studio/products/new')

    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))
    expect(screen.getByText('Enter a product name.')).toBeInTheDocument()
    expect(screen.getByText('Enter a price of zero or more.')).toBeInTheDocument()
    expect(createProduct).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: 'A printed edition' },
    })
    fireEvent.change(screen.getByLabelText(/^Price/), {
      target: { value: '-5' },
    })
    fireEvent.change(screen.getByLabelText(/^Currency/), {
      target: { value: 'US' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    expect(screen.getByText('Enter a price of zero or more.')).toBeInTheDocument()
    expect(screen.getByText('Enter a three-letter currency code.')).toBeInTheDocument()
    expect(createProduct).not.toHaveBeenCalled()
  })

  it('creates a draft product with the entered details and cover image', async () => {
    const createProduct = vi
      .spyOn(productApi, 'createProduct')
      .mockResolvedValue({ ...draftProduct, id: 14, name: 'A printed workbook' })
    renderForm('/studio/products/new')

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: 'A printed workbook' },
    })
    fireEvent.change(screen.getByLabelText(/^Short description/), {
      target: { value: 'Practical exercises for writers.' },
    })
    fireEvent.change(screen.getByLabelText(/^Full description/), {
      target: { value: 'A downloadable workbook with twelve guided exercises.' },
    })
    fireEvent.change(screen.getByLabelText(/^Product type/), {
      target: { value: 'PHYSICAL' },
    })
    fireEvent.change(screen.getByLabelText(/^Price/), {
      target: { value: '25' },
    })
    fireEvent.change(screen.getByLabelText(/^Currency/), {
      target: { value: 'ngn' },
    })
    fireEvent.change(screen.getByLabelText(/^Reference or SKU/), {
      target: { value: 'DIG-1' },
    })
    fireEvent.change(screen.getByLabelText(/^Availability/), {
      target: { value: 'UNAVAILABLE' },
    })
    fireEvent.click(
      screen.getByLabelText(/Feature this product on the public products page/),
    )
    fireEvent.change(
      screen.getByLabelText(/Choose an image from the editorial library/),
      { target: { value: '/images/editorial/photos/hero-640.jpg' } },
    )

    expect(
      screen.getByRole('heading', { name: 'A printed workbook' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))

    await waitFor(() => expect(createProduct).toHaveBeenCalledOnce())
    expect(createProduct).toHaveBeenCalledWith({
      name: 'A printed workbook',
      slug: '',
      shortDescription: 'Practical exercises for writers.',
      fullDescription:
        'A downloadable workbook with twelve guided exercises.',
      productType: 'PHYSICAL',
      coverImageUrl: '/images/editorial/photos/hero-640.jpg',
      price: '25.00',
      currency: 'NGN',
      sku: 'DIG-1',
      availability: 'UNAVAILABLE',
      status: 'DRAFT',
      isFeatured: true,
      pickupEnabled: true,
      deliveryEnabled: true,
    })
  })

  it('loads an existing product, edits it, and controls status, availability and featured state', async () => {
    vi.spyOn(productApi, 'getCreatorProduct').mockResolvedValue(draftProduct)
    const updateProduct = vi
      .spyOn(productApi, 'updateProduct')
      .mockResolvedValue({ ...draftProduct, status: 'PUBLISHED' })

    renderForm('/studio/products/8/edit')
    expect(await screen.findByDisplayValue('Existing product')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: 'Renamed product' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(
        8,
        expect.objectContaining({
          name: 'Renamed product',
          status: 'DRAFT',
          price: '24.50',
          currency: 'USD',
        }),
      )
    })

    fireEvent.click(screen.getByRole('button', { name: /publish product/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(8, { status: 'PUBLISHED' })
    })
    expect(await screen.findByText('Product published.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /mark unavailable/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(8, {
        availability: 'UNAVAILABLE',
      })
    })
    expect(
      await screen.findByText('Product marked unavailable.'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^feature$/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(8, { isFeatured: true })
    })
    expect(await screen.findByText('Product featured.')).toBeInTheDocument()
  })

  it('unpublishes and archives a published product', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    vi.spyOn(productApi, 'getCreatorProduct').mockResolvedValue({
      ...draftProduct,
      status: 'PUBLISHED',
      publishedAt: '2026-12-02T00:00:00Z',
    })
    const updateProduct = vi.spyOn(productApi, 'updateProduct').mockResolvedValue({
      ...draftProduct,
      status: 'DRAFT',
    })

    renderForm('/studio/products/8/edit')
    await screen.findByDisplayValue('Existing product')

    fireEvent.click(screen.getByRole('button', { name: /unpublish product/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(8, { status: 'DRAFT' })
    })

    fireEvent.click(screen.getByRole('button', { name: /archive product/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(8, { status: 'ARCHIVED' })
    })
  })

  it('shows loading and error states for the product and save errors', async () => {
    vi.spyOn(productApi, 'getCreatorProduct').mockImplementation(
      () => new Promise(() => {}),
    )
    const { unmount } = renderForm('/studio/products/8/edit')
    expect(screen.getByText('Loading product…')).toBeInTheDocument()
    unmount()

    vi.spyOn(productApi, 'getCreatorProduct').mockRejectedValue(
      new ApiError('Product not found.', 404),
    )
    const { unmount: unmountError } = renderForm('/studio/products/8/edit')
    expect(
      await screen.findByText('Unable to load this product.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Product not found.')).toBeInTheDocument()
    unmountError()

    vi.spyOn(productApi, 'getCreatorProduct').mockResolvedValue(draftProduct)
    vi.spyOn(productApi, 'updateProduct').mockRejectedValue(
      new ApiError('A product with this reference or SKU already exists.', 400),
    )
    renderForm('/studio/products/8/edit')
    await screen.findByDisplayValue('Existing product')
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    expect(
      await screen.findByText(
        'A product with this reference or SKU already exists.',
      ),
    ).toBeInTheDocument()
  })
})
