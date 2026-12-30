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
  mocks.createArticle.mockResolvedValue({ id: 77, slug: 'a-scheduled-story' })
})

describe('StudioArticleFormPage', () => {
  it('saves a paid scheduled story with whole KES price, access period and cover', async () => {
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
    fireEvent.change(screen.getByLabelText('Choose an image from the editorial library'), {
      target: { value: '/images/editorial/photos/hero-640.jpg' },
    })
    fireEvent.change(screen.getByLabelText('Access'), {
      target: { value: 'PAID' },
    })
    fireEvent.change(screen.getByLabelText(/Price \(KES\)/), {
      target: { value: '250' },
    })
    fireEvent.change(screen.getByLabelText(/Access period/), {
      target: { value: '30' },
    })
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'SCHEDULED' },
    })
    const scheduledDate = new Date(Date.now() + 60 * 60 * 1000)
    const scheduledLocal = new Date(
      scheduledDate.getTime() - scheduledDate.getTimezoneOffset() * 60_000,
    ).toISOString().slice(0, 16)
    fireEvent.change(screen.getByLabelText(/Schedule date and time/), {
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
      price: '250',
      currency: 'KES',
      accessDurationDays: 30,
      status: 'SCHEDULED',
      featuredImageUrl: '/images/editorial/photos/hero-640.jpg',
      imageCaption: expect.stringContaining('woman'),
    })
    expect(Date.parse(payload.scheduledAt)).toBeGreaterThan(Date.now())
    expect(payload.content[0].text).toBe('Opening preview text')
    expect(payload.previewBoundary).toBe(payload.content[0].id)
  })

  it('shows inline validation for a price below KES 10 or with cents', async () => {
    renderForm()
    fireEvent.change(screen.getByLabelText(/Title/), {
      target: { value: 'Too cheap' },
    })
    fireEvent.change(screen.getByLabelText(/Category/), {
      target: { value: 'test-category' },
    })
    fireEvent.change(screen.getByLabelText('Access'), {
      target: { value: 'PAID' },
    })
    fireEvent.change(screen.getByLabelText(/Price \(KES\)/), {
      target: { value: '9' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByText('The minimum price is KES 10.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Price \(KES\)/), {
      target: { value: '100.5' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(
      await screen.findByText('Enter a whole number of shillings, with no cents.'),
    ).toBeInTheDocument()
    expect(mocks.createArticle).not.toHaveBeenCalled()
  })

  it('opens More options for excerpt and tags, and has a collapsed SEO panel with a live preview', () => {
    renderForm()
    const toggle = screen.getByRole('button', { name: /More options/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Test tag')).toBeInTheDocument()
    expect(screen.getByText(/words ·/)).toBeInTheDocument()
    const seoPanel = screen.getByText('Search and sharing (SEO)').closest('details')
    expect(seoPanel).not.toBeNull()
    expect(seoPanel).not.toHaveAttribute('open')
    fireEvent.click(screen.getByText('Search and sharing (SEO)'))
    expect(screen.getByLabelText('Search title')).toBeInTheDocument()
    expect(screen.getByLabelText('Search description')).toBeInTheDocument()
    expect(screen.getByLabelText('Share image URL')).toBeInTheDocument()
    expect(screen.getByText(/Untitled story — The Journal/)).toBeInTheDocument()
  })
})
