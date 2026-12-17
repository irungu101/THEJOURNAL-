import { postJson } from '../auth/apiClient'

export interface NewsletterActionResponse {
  detail: string
}

export function subscribeToNewsletter(email: string): Promise<NewsletterActionResponse> {
  return postJson('/newsletter/subscribe/', { email })
}

export function completeNewsletterAction(
  action: 'confirm' | 'unsubscribe',
  token: string,
): Promise<NewsletterActionResponse> {
  return postJson(`/newsletter/${action}/`, { token })
}
