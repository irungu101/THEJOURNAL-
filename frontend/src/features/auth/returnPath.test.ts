import { describe, expect, it } from 'vitest'
import { getSafeReturnPath } from './returnPath'

describe('getSafeReturnPath rejects open redirects', () => {
  const bad = [
    'https://evil.example/steal',
    'http://evil.example',
    '//evil.example/path',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    '/javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '/articles\r\nSet-Cookie: x=1',
    ' ///evil.example',
    '/login',
    '/register?next=/account',
    '',
    null,
    undefined,
  ]

  it.each(bad)('rejects %j', (value) => {
    expect(getSafeReturnPath(value)).toBeNull()
  })

  it('accepts internal paths', () => {
    expect(getSafeReturnPath('/articles?page=2#top')).toBe('/articles?page=2#top')
    expect(getSafeReturnPath('/membership')).toBe('/membership')
  })
})
