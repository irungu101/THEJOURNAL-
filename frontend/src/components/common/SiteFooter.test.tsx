import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { defaultSiteSettings } from '../../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../../features/site/SiteSettingsContext'
import SiteFooter from './SiteFooter'

function renderFooter() {
  return render(
    <MemoryRouter>
      <SiteSettingsContext.Provider value={defaultSiteSettings}>
        <SiteFooter />
      </SiteSettingsContext.Provider>
    </MemoryRouter>,
  )
}

describe('SiteFooter', () => {
  it('renders the three link columns and the wordmark tagline', () => {
    renderFooter()
    expect(screen.getByRole('heading', { name: 'Read' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'The magazine' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Small print' })).toBeInTheDocument()
    expect(screen.getByText(defaultSiteSettings.tagline)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Stories' })).toHaveAttribute('href', '/articles')
    expect(screen.getByRole('link', { name: 'Membership' })).toHaveAttribute('href', '/membership')
    expect(screen.getAllByRole('link', { name: 'Privacy' })[0]).toHaveAttribute(
      'href',
      '/privacy-policy',
    )
  })

  it('keeps the legal row with the copyright', () => {
    renderFooter()
    expect(screen.getByText(/© \d{4} The Journal\./)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Terms' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Community guidelines' }).length).toBeGreaterThan(0)
  })
})
