import { afterEach, describe, expect, it } from 'vitest'
import {
  clearAuthenticatedQueries,
  clearReaderAccountQueries,
  queryClient,
} from './queryClient'

afterEach(() => {
  queryClient.clear()
})

describe('reader query cache', () => {
  it('clears reader-scoped data without clearing public membership plans', () => {
    queryClient.setQueryData(['reader', 12, 'memberships', 1], ['private'])
    queryClient.setQueryData(['public-membership-plans'], ['public'])

    clearReaderAccountQueries()

    expect(
      queryClient.getQueryData(['reader', 12, 'memberships', 1]),
    ).toBeUndefined()
    expect(
      queryClient.getQueryData(['public-membership-plans']),
    ).toEqual(['public'])
  })

  it('clears account-dependent caches but preserves public article lists', () => {
    queryClient.setQueryData(['reader', 12, 'account'], ['reader'])
    queryClient.setQueryData(['studio', 'dashboard'], ['studio'])
    queryClient.setQueryData(['creator', 'overview'], ['creator'])
    queryClient.setQueryData(['articles', 'detail', 'essay'], ['private'])
    queryClient.setQueryData(['articles', 'list'], ['public'])

    clearAuthenticatedQueries()

    expect(queryClient.getQueryData(['reader', 12, 'account'])).toBeUndefined()
    expect(queryClient.getQueryData(['studio', 'dashboard'])).toBeUndefined()
    expect(queryClient.getQueryData(['creator', 'overview'])).toBeUndefined()
    expect(
      queryClient.getQueryData(['articles', 'detail', 'essay']),
    ).toBeUndefined()
    expect(queryClient.getQueryData(['articles', 'list'])).toEqual(['public'])
  })
})
