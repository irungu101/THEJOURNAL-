import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../features/auth/apiClient'
import { productApi } from '../features/products/productApi'
import type { CreatorProduct } from '../features/products/productTypes'
import StudioProductsPage from './StudioProductsPage'

const draftProduct: CreatorProduct = {
  id: 3,
  name: 'A printed edition',
  slug: 'a-printed-edition',
  shortDescription: 'A limited print run.',
  fullDescription: 'A numbered print edition.',
  productType: 'PHYSICAL',
  coverImageUrl: '',
  price: '24.50',
  currency: 'USD',
  sku: 'PRINT-001',
  availability: 'AVAILABLE',
  status: 'DRAFT',
  isFeatured: false,
  publishedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}

function renderProductsPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/studio/products']}>
        <StudioProductsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('StudioProductsPage', () => {
  it('shows loading then renders products and applies filters', async () => {
    const getCreatorProducts = vi
      .spyOn(productApi, 'getCreatorProducts')
      .mockResolvedValue({
        count: 1,
        next: null,
        previous: null,
        results: [draftProduct],
      })

    renderProductsPage()
    expect(screen.getByText('Loading publication products…')).toBeInTheDocument()

    expect(
      await screen.findByRole('heading', { name: 'A printed edition' }),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Physical product').length).toBeGreaterThan(0)
    expect(screen.getByText('SKU: PRINT-001')).toBeInTheDocument()
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Available').length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'PUBLISHED' },
    })
    await waitFor(() => {
      expect(getCreatorProducts).toHaveBeenLastCalledWith({
        search: undefined,
        status: 'PUBLISHED',
        availability: '',
        productType: '',
        featured: '',
        page: 1,
        pageSize: 12,
      })
    })

    fireEvent.change(screen.getByPlaceholderText('Search products'), {
      target: { value: 'print' },
    })
    fireEvent.change(screen.getByLabelText('Product type'), {
      target: { value: 'DIGITAL' },
    })
    fireEvent.change(screen.getByLabelText('Availability'), {
      target: { value: 'UNAVAILABLE' },
    })
    fireEvent.change(screen.getByLabelText('Featured'), {
      target: { value: 'true' },
    })
    await waitFor(() => {
      expect(getCreatorProducts).toHaveBeenLastCalledWith({
        search: 'print',
        status: 'PUBLISHED',
        availability: 'UNAVAILABLE',
        productType: 'DIGITAL',
        featured: 'true',
        page: 1,
        pageSize: 12,
      })
    })
  })

  it('shows empty and error states with retry', async () => {
    vi.spyOn(productApi, 'getCreatorProducts').mockResolvedValueOnce({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    const { unmount } = renderProductsPage()
    expect(await screen.findByText('No products yet.')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /Create a product/i }),
    ).toHaveAttribute('href', '/studio/products/new')
    unmount()

    const getCreatorProducts = vi
      .spyOn(productApi, 'getCreatorProducts')
      .mockRejectedValueOnce(new ApiError('Products service error.', 503))
    renderProductsPage()
    expect(await screen.findByText('Products are unavailable.')).toBeInTheDocument()
    expect(screen.getByText('Products service error.')).toBeInTheDocument()
    getCreatorProducts.mockResolvedValueOnce({
      count: 1,
      next: null,
      previous: null,
      results: [draftProduct],
    })
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(
      await screen.findByRole('heading', { name: 'A printed edition' }),
    ).toBeInTheDocument()
  })

  it('publishes a draft product and unpublishes or archives a published product', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    const getCreatorProducts = vi
      .spyOn(productApi, 'getCreatorProducts')
      .mockResolvedValue({
        count: 1,
        next: null,
        previous: null,
        results: [draftProduct],
      })
    const updateProduct = vi
      .spyOn(productApi, 'updateProduct')
      .mockResolvedValue({ ...draftProduct, status: 'PUBLISHED' })

    const { unmount } = renderProductsPage()
    await screen.findByRole('heading', { name: 'A printed edition' })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, { status: 'PUBLISHED' })
    })
    unmount()

    const publishedProduct: CreatorProduct = {
      ...draftProduct,
      status: 'PUBLISHED',
      publishedAt: '2026-12-02T00:00:00Z',
    }
    getCreatorProducts.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [publishedProduct],
    })
    updateProduct.mockReset()
    updateProduct
      .mockResolvedValueOnce({ ...publishedProduct, status: 'DRAFT' })
      .mockResolvedValueOnce({ ...publishedProduct, status: 'ARCHIVED' })
    renderProductsPage()
    await screen.findByRole('heading', { name: 'A printed edition' })

    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, { status: 'DRAFT' })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, { status: 'ARCHIVED' })
    })
  })

  it('toggles availability and featured status', async () => {
    const updateProduct = vi
      .spyOn(productApi, 'updateProduct')
      .mockResolvedValue(draftProduct)
    vi.spyOn(productApi, 'getCreatorProducts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [draftProduct],
    })

    const { unmount } = renderProductsPage()
    await screen.findByRole('heading', { name: 'A printed edition' })
    fireEvent.click(screen.getByRole('button', { name: /mark unavailable/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, {
        availability: 'UNAVAILABLE',
      })
    })
    fireEvent.click(screen.getByRole('button', { name: /^feature$/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, { isFeatured: true })
    })
    unmount()

    vi.spyOn(productApi, 'getCreatorProducts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          ...draftProduct,
          availability: 'UNAVAILABLE',
          isFeatured: true,
        },
      ],
    })
    renderProductsPage()
    await screen.findByRole('heading', { name: 'A printed edition' })
    fireEvent.click(screen.getByRole('button', { name: /mark available/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, {
        availability: 'AVAILABLE',
      })
    })
    fireEvent.click(screen.getByRole('button', { name: /^unfeature$/i }))
    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(3, { isFeatured: false })
    })
  })

  it('shows an action error when a product update fails', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    vi.spyOn(productApi, 'getCreatorProducts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{ ...draftProduct, status: 'PUBLISHED' }],
    })
    vi.spyOn(productApi, 'updateProduct').mockRejectedValue(
      new ApiError('The product could not be updated.', 503),
    )
    renderProductsPage()
    await screen.findByRole('heading', { name: 'A printed edition' })
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
    expect(
      await screen.findByText('The product could not be updated.'),
    ).toBeInTheDocument()
  })
})
