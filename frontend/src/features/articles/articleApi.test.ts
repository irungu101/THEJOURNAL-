import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, articleApi } from './articleApi'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('articleApi', () => {
  it('initializes article checkout with only an article id and maps the response', async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const url = String(input)
        const body = url.endsWith('/auth/csrf/')
          ? { csrf_token: 'csrf-token' }
          : {
              status: 'initialized',
              authorization_url: 'https://checkout.paystack.com/session',
              reference: 'ART-checkout-reference',
              access_code: 'provider-code',
            }
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(articleApi.initializeArticlePurchase(21)).resolves.toEqual({
      status: 'initialized',
      authorizationUrl: 'https://checkout.paystack.com/session',
      reference: 'ART-checkout-reference',
      accessCode: 'provider-code',
    })

    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/payments/article/initialize/',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ article_id: 21, terms_accepted: true }),
      }),
    )
  })

  it('maps server-verified article purchase status and article details', async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const url = String(input)
        const body = url.endsWith('/auth/csrf/')
          ? { csrf_token: 'csrf-token' }
          : {
              status: 'successful',
              reference: 'ART-verified-reference',
              purchase: {
                id: 8,
                article_id: 21,
                article_slug: 'premium-story',
                article_title: 'Premium story',
              },
            }
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      articleApi.verifyArticlePurchasePayment('ART-verified-reference'),
    ).resolves.toEqual({
      status: 'successful',
      reference: 'ART-verified-reference',
      purchase: {
        id: 8,
        articleId: 21,
        articleSlug: 'premium-story',
        articleTitle: 'Premium story',
      },
    })

    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/payments/article/verify/',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reference: 'ART-verified-reference' }),
      }),
    )
  })

  it('returns an existing pending purchase reference without creating a checkout', async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const body = String(input).endsWith('/auth/csrf/')
          ? { csrf_token: 'csrf-token' }
          : {
              status: 'pending',
              reference: 'ART-existing-reference',
            }
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(articleApi.initializeArticlePurchase(21)).resolves.toEqual({
      status: 'pending',
      reference: 'ART-existing-reference',
    })
  })

  it('aborts a detail request that does not complete and reports a retryable error', async () => {
    vi.useFakeTimers()
    let requestSignal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        requestSignal = init?.signal ?? undefined
        return new Promise<Response>((_resolve, reject) => {
          requestSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          )
        })
      }),
    )

    const result = articleApi.getArticleBySlug('a-story').catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(15_000)
    const error = await result

    expect(requestSignal?.aborted).toBe(true)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 408,
      message: 'The article request timed out. Please try again.',
    })
  })
})
