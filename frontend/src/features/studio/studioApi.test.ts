import { afterEach, describe, expect, it, vi } from 'vitest'
import { studioApi } from './studioApi'

afterEach(() => {
  vi.unstubAllGlobals()
})

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('studioApi', () => {
  it('maps recent community activity using the backend author_name field', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          generated_at: '2025-01-15T12:00:00Z',
          financial_period: {
            start: '2025-01-01T00:00:00Z',
            end: '2025-01-15T12:00:00Z',
            timezone: 'UTC',
            label: 'Current calendar month to date',
          },
          summary: {
            registered_readers: 1,
            active_memberships: 0,
            published_articles: 1,
            draft_articles: 0,
            promotions: 0,
            eligible_promotions: 0,
          },
          revenue: { memberships: [], article_purchases: [] },
          recent_readers: [],
          recent_transactions: [],
          recent_community_activity: [
            {
              id: 4,
              article_title: 'A story',
              article_slug: 'a-story',
              author_name: 'Reader One',
              content: 'A response',
              status: 'PUBLISHED',
              created_at: '2025-01-15T10:00:00Z',
            },
          ],
        }),
      ),
    )

    const dashboard = await studioApi.getDashboard()
    expect(dashboard.recentCommunityActivity[0]).toMatchObject({
      articleTitle: 'A story',
      articleSlug: 'a-story',
      readerName: 'Reader One',
    })
  })

  it('maps the article slug on moderation comments', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: 7,
              article_title: 'A story title',
              article_slug: 'a-story-slug',
              author_name: 'Reader One',
              content: 'A response',
              status: 'PUBLISHED',
              moderated_at: null,
              moderation_note: '',
              created_at: '2025-01-15T10:00:00Z',
            },
          ],
        }),
      ),
    )

    const comments = await studioApi.getCommunityComments()
    expect(comments.results[0]).toMatchObject({
      articleTitle: 'A story title',
      articleSlug: 'a-story-slug',
    })
  })
})
