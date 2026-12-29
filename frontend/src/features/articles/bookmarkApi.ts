import { deleteJson, getJson, postJson } from '../auth/apiClient'

export interface Bookmark {
  id: number
  article: {
    id: number
    slug: string
    title: string
    subtitle?: string
    featured_image_url?: string
    featuredImageUrl?: string
  }
  created_at: string
}

export const bookmarkApi = {
  list(): Promise<Bookmark[] | { results?: Bookmark[] }> {
    return getJson<Bookmark[] | { results?: Bookmark[] }>('/bookmarks/')
  },
  add(slug: string): Promise<Bookmark> {
    return postJson<Bookmark>('/bookmarks/', { slug })
  },
  remove(slug: string): Promise<void> {
    return deleteJson<void>(`/bookmarks/${encodeURIComponent(slug)}/`)
  },
}