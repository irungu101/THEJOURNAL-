import { useEffect } from 'react'

/**
 * Set the browser tab title and meta description for the current page.
 * The server also renders these tags; this keeps client-side navigation in sync.
 */
export function usePageMeta(title: string, description?: string) {
  useEffect(() => {
    document.title = title
    if (!description) return
    let tag = document.head.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (!tag) {
      tag = document.createElement('meta')
      tag.name = 'description'
      document.head.appendChild(tag)
    }
    tag.setAttribute('content', description)
  }, [title, description])
}
