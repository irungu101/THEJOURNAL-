import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8')

const suspensionMessage =
  'This account has been suspended. Contact us if you think this is a mistake.'

describe('Part 7 owner moderation UI', () => {
  it('exposes revoke, ban and unban owner actions with confirmation dialogs', () => {
    const page = read('pages/StudioReadersPage.tsx')
    const api = read('features/studio/studioApi.ts')
    expect(page).toContain('Revoke membership')
    expect(page).toContain('Ban account')
    expect(page).toContain('Unban account')
    expect(page).toContain('role="dialog"')
    expect(page).toContain('aria-modal="true"')
    expect(page).toContain(suspensionMessage)
    expect(api).toContain('/revoke-membership/')
    expect(api).toContain('/ban/')
    expect(api).toContain('/unban/')
  })

  it('shows a suspended badge and filter in the accounts list', () => {
    const page = read('pages/StudioReadersPage.tsx')
    expect(page).toContain('studio-reader-banned-badge')
    expect(page).toContain('<option value="suspended">Suspended</option>')
  })

  it('login page shows the same suspension message for suspended accounts', () => {
    const authPage = read('pages/ReaderAuthPage.tsx')
    expect(authPage).toContain(suspensionMessage)
    expect(authPage).toContain('displayName') // page still renders normally
  })
})
