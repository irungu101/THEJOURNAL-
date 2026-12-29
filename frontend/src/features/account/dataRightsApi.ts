import { getJson, postJson } from '../auth/apiClient'

export async function downloadMyData(): Promise<void> {
  const data = await getJson<Record<string, unknown>>('/auth/account/export/')
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'my-journal-data.json'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function deleteMyAccount(password: string): Promise<{ detail: string }> {
  return postJson<{ detail: string }>('/auth/account/delete/', { password })
}
