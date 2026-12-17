import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StudioArticleFormPage from './StudioArticleFormPage'

const mocks = vi.hoisted(() => ({
  createArticle: vi.fn(),
  updateArticle: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useCategories: () => ({
    data: [{ id: 1, name: 'Test category', slug: 'test-category' }],
    isLoading: false,
    isError: false,
  }),
  useTags: () => ({
    data: [{ id: 1, name: 'Test tag', slug: 'test-tag' }],
    isLoading: false,
    isError: false,
  }),
  useCreateArticle: () => ({
    mutateAsync: mocks.createArticle,
    isPending: false,
  }),
  useUpdateArticle: () => ({
    mutateAsync: mocks.updateArticle,
    isPending: false,
  }),
  useCreatorArticle: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
  }),
}))

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/studio/articles/new']}>
        <StudioArticleFormPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mocks.createArticle.mockReset()
  mocks.updateArticle.mockReset()
  mocks.createArticle.mockResolvedValue({})
})

describe('StudioArticleFormPage', () => {
  it('saves an article with configured individual price, schedule and selected cover', async () => {
    renderForm()

    fireEvent.change(screen.getByLabelText(/Title/), {
      target: { value: 'A scheduled story' },
    })
    fireEvent.change(screen.getByLabelText(/Category/), {
      target: { value: 'test-category' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Paragraph' }))
    fireEvent.change(screen.getByLabelText('Paragraph 1'), {
      target: { value: 'Opening preview text' },
    })
    fireEvent.change(screen.getByLabelText('Access type'), {
      target: { value: 'ONE_TIME_PURCHASE' },
    })
    fireEvent.change(screen.getByLabelText(/Individual article price/), {
      target: { value: '250.00' },
    })
    fireEvent.change(screen.getByLabelText('Currency'), {
      target: { value: 'NGN' },
    })
    fireEvent.change(screen.getByLabelText('Choose an image from the editorial library'), {
      target: { value: '/images/editorial/photos/hero-640.jpg' },
    })
    const scheduledDate = new Date(Date.now() + 60 * 60 * 1000)
    const scheduledLocal = new Date(
      scheduledDate.getTime() - scheduledDate.getTimezoneOffset() * 60_000,
    ).toISOString().slice(0, 16)
    fireEvent.change(screen.getByLabelText(/Scheduled publication time/), {
      target: { value: scheduledLocal },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Schedule article' }))

    await waitFor(() => {
      expect(mocks.createArticle).toHaveBeenCalledOnce()
    })
    const payload = mocks.createArticle.mock.calls[0][0]
    expect(payload).toMatchObject({
      title: 'A scheduled story',
      category: 'test-category',
      accessType: 'ONE_TIME_PURCHASE',
      price: '250.00',
      currency: 'NGN',
      status: 'SCHEDULED',
      featuredImageUrl: '/images/editorial/photos/hero-640.jpg',
      imageCaption: expect.stringContaining('woman'),
    })
    expect(Date.parse(payload.scheduledAt)).toBeGreaterThan(Date.now())
    expect(payload.content[0].text).toBe('Opening preview text')
  })
})
