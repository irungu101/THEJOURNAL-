import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AuthContext } from '../../features/auth/auth-context'
import type { AuthContextValue } from '../../features/auth/authTypes'
import { ReaderAccessContext } from '../../features/articles/ReaderAccessContext'
import type { ReaderAccessState } from '../../features/articles/ReaderAccessContext'
import { getArticleAccessBadge } from '../../features/articles/access'
import { toArticleCardData } from '../../features/articles/articleUtils'
import type { ArticleCardData } from '../../types/article'
import ArticleCard from './ArticleCard'

const photo = {
  src: '/image.jpg',
  srcSet: '/image.jpg 640w',
  alt: 'A photo',
  width: 1200,
  height: 800,
  photographer: 'Photographer',
  photographerUrl: '#',
  sourceUrl: '#',
  fallback: {
    src: '/fallback.jpg',
    srcSet: '/fallback.jpg 640w',
    alt: 'Fallback',
    width: 1200,
    height: 800,
    photographer: 'Photographer',
    photographerUrl: '#',
    sourceUrl: '#',
  },
}

function makeArticle(overrides: Partial<ArticleCardData> = {}): ArticleCardData {
  return {
    id: 1,
    slug: 'story',
    title: 'A story title',
    excerpt: 'A short excerpt.',
    photo,
    category: 'Culture',
    tags: [],
    author: 'The Journal',
    publishedAt: '2026-12-01T10:00:00Z',
    readingTime: 4,
    access: { type: 'FREE' },
    ...overrides,
  }
}

function renderCard(
  article: ArticleCardData,
  access: ReaderAccessState = { hasActivePass: false, unlockedSlugs: new Set() },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  const auth: AuthContextValue = {
    user: null,
    isLoading: false,
    authError: null,
    login: async () => {},
    register: async () => {},
    logout: async () => {},
    retrySession: async () => {},
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ReaderAccessContext.Provider value={access}>
          <MemoryRouter>
            <ArticleCard article={article} />
          </MemoryRouter>
        </ReaderAccessContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ArticleCard structure', () => {
  it('keeps the same structure with and without an excerpt', () => {
    const { container: withExcerpt, unmount } = renderCard(makeArticle())
    const withClasses = Array.from(withExcerpt.querySelectorAll('article *')).map(
      (node) => node.className,
    )
    expect(withExcerpt.querySelector('.article-card-excerpt')).toBeInTheDocument()
    expect(withExcerpt.querySelector('.article-card-footer')).toBeInTheDocument()
    expect(withExcerpt.querySelector('.article-access-badge')).toBeInTheDocument()
    expect(withExcerpt.querySelector('.article-participation')).toBeNull()
    unmount()

    const { container: withoutExcerpt } = renderCard(makeArticle({ excerpt: '' }))
    const withoutClasses = Array.from(withoutExcerpt.querySelectorAll('article *')).map(
      (node) => node.className,
    )
    expect(withoutExcerpt.querySelector('.article-card-excerpt')).toBeInTheDocument()
    expect(withoutExcerpt.querySelector('.article-card-footer')).toBeInTheDocument()
    expect(withoutClasses).toEqual(withClasses)
  })

  it('shows the pill text and tone class for free, paid, member and unlocked states', () => {
    const { container: freeView, unmount } = renderCard(makeArticle())
    expect(screen.getByText('Free')).toBeInTheDocument()
    expect(freeView.querySelector('.article-access-pill')).toHaveClass('is-free')
    unmount()

    const paid = makeArticle({
      slug: 'paid-story',
      access: { type: 'ONE_TIME_PURCHASE' },
      price: '10.00',
      currency: 'KES',
    })
    const paidView = renderCard(paid)
    expect(screen.getByText('KES 10')).toBeInTheDocument()
    expect(paidView.container.querySelector('.article-access-pill')).toHaveClass('is-paid')
    expect(screen.queryByText('Individual access')).toBeNull()
    paidView.unmount()

    const memberView = renderCard(paid, {
      hasActivePass: true,
      unlockedSlugs: new Set(),
    })
    expect(screen.getByText('Included')).toBeInTheDocument()
    expect(memberView.container.querySelector('.article-access-pill')).toHaveClass('is-member')
    memberView.unmount()

    const unlockedView = renderCard(paid, {
      hasActivePass: false,
      unlockedSlugs: new Set(['paid-story']),
    })
    expect(screen.getByText('Unlocked')).toBeInTheDocument()
    expect(unlockedView.container.querySelector('.article-access-pill')).toHaveClass(
      'is-unlocked',
    )
  })

  it('uses the public preview text as the excerpt fallback and keeps the footer pinned', () => {
    const card = toArticleCardData({
      id: 9,
      slug: 'preview-story',
      title: 'Preview story',
      subtitle: '',
      preview_text: 'Only the public preview.',
      author: { id: 1, email: 'a@example.test', role: 'CREATOR' },
      category: { id: 1, name: 'Culture', slug: 'culture', description: '' },
      tags: [],
      status: 'PUBLISHED',
      access_type: 'ONE_TIME_PURCHASE',
      price: '10.00',
      currency: 'KES',
      published_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
      is_featured: false,
      reading_time_minutes: 3,
    })
    expect(card.excerpt).toBe('Only the public preview.')
    const { container } = renderCard(card)
    expect(container.querySelector('.article-card-excerpt')).toHaveTextContent(
      'Only the public preview.',
    )
    expect(container.querySelector('.article-card-footer')).toBeInTheDocument()
  })

  it('formats badge text through the shared helper', () => {
    expect(getArticleAccessBadge({ type: 'FREE' })).toBe('Free')
    expect(
      getArticleAccessBadge(
        { type: 'ONE_TIME_PURCHASE', price: '50', currency: 'KES' },
        { hasActivePass: true },
      ),
    ).toBe('Included with your membership')
    expect(
      getArticleAccessBadge(
        { type: 'MEMBER_OR_PURCHASE', price: '150', currency: 'KES' },
        { hasActivePass: false, hasUnlocked: true },
      ),
    ).toBe('Unlocked')
  })
})
