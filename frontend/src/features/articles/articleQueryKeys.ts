export const articleQueryKeys = {
  all: ['articles'] as const,
  list: (filters: object = {}) =>
    ['articles', 'list', filters] as const,
  detail: (slug: string, sessionScope: string = 'anonymous') =>
    ['articles', 'detail', sessionScope, slug] as const,
  comments: (slug: string) => ['articles', 'comments', slug] as const,
  communityDiscussions: (page: number, pageSize: number) =>
    ['community', 'discussions', page, pageSize] as const,

  categories: {
    all: ['categories'] as const,
    list: () => ['categories', 'list'] as const,
    detail: (slug: string) => ['categories', 'detail', slug] as const,
  },

  tags: {
    all: ['tags'] as const,
    list: () => ['tags', 'list'] as const,
  },

  creator: {
    all: ['creator', 'articles'] as const,
    list: (filters: object = {}) =>
      ['creator', 'articles', 'list', filters] as const,
    detail: (id: number) => ['creator', 'articles', 'detail', id] as const,
  },
}
