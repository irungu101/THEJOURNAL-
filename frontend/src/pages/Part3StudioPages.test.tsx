import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCategories, useCreatorArticles } from '../features/articles/articleQueries'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import { organiseApi } from '../features/studio/organiseApi'
import StudioEventCheckInPage from './StudioEventCheckInPage'
import StudioHomepagePage from './StudioHomepagePage'
import StudioOrganisePage from './StudioOrganisePage'

vi.mock('../features/articles/articleQueries', () => ({
  useCategories: vi.fn(),
  useCreatorArticles: vi.fn(),
}))

const baseSettings = {
  site_name: 'The Journal',
  tagline: 'A space for the in-between',
  events_enabled: true,
  shop_enabled: true,
  announcement_text: '',
  announcement_link: '',
  announcement_enabled: false,
  announcement_end_at: null,
  studio_banner_url: '',
  owner_notification_email: '',
  homepage_headline: 'Old headline',
  homepage_paragraph: 'Old paragraph',
  homepage_featured_slug: '',
  homepage_categories: [],
  selected_work: [],
  seo_title: '',
  seo_description: '',
  seo_image_url: '',
  updated_at: '2026-12-01T00:00:00Z',
}

beforeEach(() => {
  vi.mocked(useCategories).mockReturnValue({
    data: [
      { id: 1, name: 'Culture', slug: 'culture', description: '', article_count: 2 },
      { id: 2, name: 'Ideas', slug: 'ideas', description: '', article_count: 1 },
    ],
    isLoading: false,
    isError: false,
  } as never)
  vi.mocked(useCreatorArticles).mockReturnValue({
    data: {
      results: [
        { id: 1, slug: 'public-story', title: 'Public Story', status: 'PUBLISHED' },
        { id: 2, slug: 'draft-story', title: 'Draft Story', status: 'DRAFT' },
      ],
    },
    isLoading: false,
  } as never)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 3 Studio screens', () => {
  it('homepage screen saves intro, featured article, categories and selected work', async () => {
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue(baseSettings as never)
    const updateSpy = vi.spyOn(siteSettingsApi, 'updateStudio').mockResolvedValue({
      ...baseSettings,
      homepage_headline: 'A new headline',
    } as never)
    render(
      <MemoryRouter>
        <StudioHomepagePage />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Homepage' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View homepage/i })).toHaveAttribute('href', '/')
    await waitFor(() => expect(screen.getByLabelText(/Intro headline/)).toHaveValue('Old headline'))
    await userEvent.clear(screen.getByLabelText(/Intro headline/))
    await userEvent.type(screen.getByLabelText(/Intro headline/), 'A new headline')
    await userEvent.selectOptions(screen.getByLabelText('Featured story'), 'public-story')
    expect(screen.queryByRole('option', { name: 'Draft Story' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Ideas'))

    await userEvent.click(screen.getByRole('button', { name: /Add work item/ }))
    await userEvent.type(screen.getAllByLabelText(/^Title/)[0], 'First work')
    await userEvent.type(screen.getAllByLabelText(/^Link/)[0], 'https://example.test/work')
    await userEvent.type(screen.getAllByLabelText('Short description')[0], 'A short note')
    await userEvent.click(screen.getByRole('button', { name: /Save homepage/ }))

    await waitFor(() => expect(updateSpy).toHaveBeenCalled())
    const payload = updateSpy.mock.calls[0][0]
    expect(payload.homepage_headline).toBe('A new headline')
    expect(payload.homepage_featured_slug).toBe('public-story')
    expect(payload.homepage_categories).toEqual(['ideas'])
    expect(payload.selected_work).toEqual([
      {
        title: 'First work',
        description: 'A short note',
        url: 'https://example.test/work',
        image_url: '',
        order: 0,
        active: true,
      },
    ])
    expect(await screen.findByText(/Homepage saved/)).toBeInTheDocument()
  })

  it('organise screen adds, renames, deletes with reassignment, and merges tags', async () => {
    vi.spyOn(organiseApi, 'listCategories').mockResolvedValue({
      count: 2,
      results: [
        { id: 1, name: 'Culture', slug: 'culture', description: '', display_order: 0, is_active: true, article_count: 2 },
        { id: 2, name: 'Ideas', slug: 'ideas', description: '', display_order: 1, is_active: true, article_count: 0 },
      ],
    })
    vi.spyOn(organiseApi, 'listTags').mockResolvedValue({
      count: 2,
      results: [
        { id: 10, name: 'Essays', slug: 'essays', article_count: 1 },
        { id: 11, name: 'Notes', slug: 'notes', article_count: 0 },
      ],
    })
    const createCategory = vi.spyOn(organiseApi, 'createCategory').mockResolvedValue({
      id: 3, name: 'Travel', slug: 'travel', description: '', display_order: 0, is_active: true, article_count: 0,
    })
    const updateCategory = vi.spyOn(organiseApi, 'updateCategory').mockResolvedValue({} as never)
    const deleteCategory = vi.spyOn(organiseApi, 'deleteCategory').mockResolvedValue(undefined)
    const mergeTag = vi.spyOn(organiseApi, 'mergeTag').mockResolvedValue({
      merged_into: 11, moved_articles: 1, article_count: 1,
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(
      <MemoryRouter>
        <StudioOrganisePage />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Organise' })).toBeInTheDocument()
    expect(await screen.findByDisplayValue('Culture')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('New category name'), 'Travel')
    await userEvent.click(screen.getByRole('button', { name: /Add category/ }))
    await waitFor(() => expect(createCategory).toHaveBeenCalledWith({ name: 'Travel', display_order: 0 }))

    const categoryInputs = screen.getAllByLabelText(/Category name/)
    await userEvent.clear(categoryInputs[0])
    await userEvent.type(categoryInputs[0], 'Arts')
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0])
    await waitFor(() =>
      expect(updateCategory).toHaveBeenCalledWith(1, { name: 'Arts', display_order: 0 }),
    )

    await userEvent.click(screen.getAllByRole('button', { name: /Delete/ })[0])
    expect(await screen.findByText(/Choose where to move these articles/)).toBeInTheDocument()
    expect(deleteCategory).not.toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText('Move articles to'), '2')
    await userEvent.click(screen.getAllByRole('button', { name: /Delete/ })[0])
    await waitFor(() => expect(deleteCategory).toHaveBeenCalledWith(1, 2))

    await userEvent.selectOptions(screen.getAllByLabelText('Merge into')[0], '11')
    await userEvent.click(screen.getAllByRole('button', { name: 'Merge' })[0])
    await waitFor(() => expect(mergeTag).toHaveBeenCalledWith(10, 11))
  })

  it('event check-in screen shows sold versus capacity, revenue, checked-in and resend action', async () => {
    vi.spyOn(organiseApi, 'getEventDashboard').mockResolvedValue({
      event: { id: 1, title: 'Reading night', slug: 'reading-night' },
      capacity: 10,
      tickets_sold: 2,
      checked_in: 1,
      revenue: '1000.00',
      currency: 'KES',
      orders: [
        {
          id: 5,
          holder_name: 'Reader',
          holder_email: 'reader@example.test',
          quantity: 2,
          amount: '1000.00',
          status: 'SUCCESSFUL',
          created_at: '2026-12-01T10:00:00Z',
        },
      ],
    })
    const resend = vi.spyOn(organiseApi, 'resendTicket').mockResolvedValue({
      sent: true,
      detail: 'Ticket sent to the ticket holder.',
    })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ event: 'Reading night', attendees: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    render(
      <MemoryRouter initialEntries={['/studio/events/1/checkin']}>
        <Routes>
          <Route element={<StudioEventCheckInPage />} path="/studio/events/:eventId/checkin" />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Tickets sold')).toBeInTheDocument()
    const progress = screen.getByRole('progressbar', { name: 'Tickets sold versus capacity' })
    expect(progress).toHaveAttribute('aria-valuenow', '2')
    expect(progress).toHaveAttribute('aria-valuemax', '10')
    expect(screen.getAllByText('KES 1,000').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Open scanner for this event/ })).toHaveAttribute(
      'href',
      '/studio/scan?event=1',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Resend ticket' }))
    await waitFor(() => expect(resend).toHaveBeenCalledWith(1, 5))
    expect(await screen.findByText('Ticket sent to the ticket holder.')).toBeInTheDocument()
  })
})
