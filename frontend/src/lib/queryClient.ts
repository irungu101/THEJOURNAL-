import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: false,
    },
  },
})

export function clearArticleDetailQueries(): void {
  queryClient.removeQueries({
    predicate: (query) =>
      query.queryKey[0] === 'articles'
      && query.queryKey[1] === 'detail',
  })
}

export function clearReaderAccountQueries(): void {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] === 'reader',
  })
}

export function clearAuthenticatedQueries(): void {
  queryClient.removeQueries({
    predicate: (query) =>
      query.queryKey[0] === 'reader'
      || query.queryKey[0] === 'studio'
      || query.queryKey[0] === 'creator'
      || (
        query.queryKey[0] === 'articles'
        && query.queryKey[1] === 'detail'
      ),
  })
}