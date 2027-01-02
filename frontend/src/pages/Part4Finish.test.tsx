import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import SiteFooter from '../components/common/SiteFooter'
import { TermsOfServicePage } from './LegalPages'

describe('Part 4 redesign checks', () => {
  it('footer has a brand block, three link columns and an inline legal row', () => {
    const { container } = render(
      <MemoryRouter>
        <SiteFooter />
      </MemoryRouter>,
    )
    const footer = container.querySelector('footer.ed-footer') as HTMLElement
    expect(footer).not.toBeNull()
    const columns = footer.querySelectorAll('.ed-footer-links > div')
    expect(columns).toHaveLength(3)

    const readColumn = within(columns[0] as HTMLElement)
    expect(readColumn.getByRole('heading', { name: 'Read' })).toBeInTheDocument()
    const readHrefs = readColumn.getAllByRole('link').map((link) => link.getAttribute('href'))
    expect(readHrefs).toEqual(['/articles', '/articles#categories', '/#newsletter'])

    const siteColumn = within(columns[1] as HTMLElement)
    expect(siteColumn.getByRole('heading', { name: 'The magazine' })).toBeInTheDocument()
    const siteHrefs = siteColumn.getAllByRole('link').map((link) => link.getAttribute('href'))
    expect(siteHrefs).toEqual(['/about', '/membership', '/community', '/contact'])

    const legalColumn = within(columns[2] as HTMLElement)
    expect(legalColumn.getByRole('heading', { name: 'Small print' })).toBeInTheDocument()
    const legalHrefs = legalColumn.getAllByRole('link').map((link) => link.getAttribute('href'))
    expect(legalHrefs).toEqual([
      '/terms-of-service',
      '/privacy-policy',
      '/refund-policy',
      '/community-guidelines',
    ])

    expect(footer.querySelector('.ed-footer-bottom')?.textContent).toMatch(/©\s*\d{4}\s+The Journal\./)
    expect(footer.querySelectorAll('.ed-footer-legal a')).toHaveLength(4)
    expect(within(footer).queryByRole('link', { name: /Log in|Sign up|Search/i })).not.toBeInTheDocument()
    expect(within(footer).queryByRole('heading', { name: /more|follow/i })).not.toBeInTheDocument()
  })

  it('legal pages use the 760px reading column with a contents list and anchor ids', async () => {
    const { container } = render(
      <MemoryRouter>
        <TermsOfServicePage />
      </MemoryRouter>,
    )
    expect(container.querySelector('.ed-container .ed-measure.legal-measure')).not.toBeNull()
    const body = container.querySelector('.legal-body.ed-reading-column') as HTMLElement
    expect(body).not.toBeNull()

    const toc = await screen.findByRole('navigation', { name: 'Contents' })
    const tocLinks = within(toc).getAllByRole('link')
    expect(tocLinks.length).toBeGreaterThan(0)
    expect(tocLinks.length).toBe(body.querySelectorAll('h2').length)
    for (const heading of Array.from(body.querySelectorAll('h2'))) {
      expect(heading.id).not.toBe('')
      expect(container.querySelector(`#${heading.id}`)).toBe(heading)
      const link = tocLinks.find((item) => item.getAttribute('href') === `#${heading.id}`)
      expect(link).toBeTruthy()
    }

    const foundation = readFileSync(resolve(__dirname, '../styles/layout-foundation.css'), 'utf8')
    const editorial = readFileSync(resolve(__dirname, '../styles/editorial.css'), 'utf8')
    expect(foundation).toMatch(/\.ed-measure[\s\S]*?max-width:\s*var\(--measure\)/)
    expect(editorial).toMatch(/--measure:\s*700px/)
    expect(foundation).toMatch(/\.ed-reading-column/)
  })
})
