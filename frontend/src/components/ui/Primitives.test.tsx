import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import {
  Avatar,
  Band,
  Chip,
  Container,
  DataTable,
  EmptyState,
  Grid12,
  Panel,
  ReadingColumn,
  Rule,
  Section,
  Skeleton,
  StatCard,
} from './Primitives'

const css = readFileSync(resolve(__dirname, '../../styles/editorial.css'), 'utf8')
const indexHtml = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8')

describe('Shared benchmark primitives', () => {
  it('uses the token system, 2px card radius and no shadows', () => {
    expect(css).toMatch(/--radius-card:\s*2px/)
    expect(css).toMatch(/--radius-button:\s*4px/)
    expect(css).toMatch(/--shadow-menu:\s*none/)
    expect(css).toMatch(/\.pr-panel\s*\{[^}]*border-radius:\s*var\(--radius-card\)/)
    expect(css).toMatch(/\.pr-panel\s*\{[^}]*box-shadow:\s*none/)
    expect(css).toMatch(/\.pr-stat\s*\{[^}]*border-radius:\s*var\(--radius-card\)/)
    expect(css).toMatch(/\.pr-container\s*\{[^}]*max-width:\s*var\(--container-public\)/)
    expect(css).toMatch(/\.pr-reading-column\s*\{[^}]*max-width:\s*var\(--measure\)/)
    expect(css).toMatch(/\.pr-avatar\s*\{[^}]*border-radius:\s*9999px/)
    expect(css).toMatch(/\.pr-table\s*\{[^}]*border-collapse:\s*collapse/)
  })

  it('loads Bodoni Moda, Newsreader and Inter with display=swap and preconnect', () => {
    expect(indexHtml).toContain('Bodoni+Moda')
    expect(indexHtml).toContain('Newsreader')
    expect(indexHtml).toContain('Inter:wght@400;500;600')
    expect(indexHtml).toContain('display=swap')
    expect(indexHtml).toContain('display=swap')
    expect(indexHtml).toContain('preconnect')
    expect(indexHtml).toMatch(/rel="preload"[^>]*as="style"/)
  })

  it('renders containers, bands, grids, rules and reading column', () => {
    const { container } = render(
      <div>
        <Band tone="low" data-testid="band">
          <Container variant="home" data-testid="container">
            <Grid12 data-testid="grid">
              <ReadingColumn data-testid="reading">Text</ReadingColumn>
            </Grid12>
          </Container>
        </Band>
        <Rule />
        <Section data-testid="section">Body</Section>
      </div>,
    )
    expect(screen.getByTestId('band')).toHaveClass('pr-band', 'pr-band--low')
    expect(screen.getByTestId('container')).toHaveClass('pr-container', 'pr-container--home')
    expect(screen.getByTestId('grid')).toHaveClass('pr-grid-12')
    expect(screen.getByTestId('reading')).toHaveClass('pr-reading-column')
    expect(container.querySelector('hr.pr-rule')).not.toBeNull()
    expect(screen.getByTestId('section')).toHaveClass('pr-section')
  })

  it('renders chips, panels, stat cards, avatars, empty states and skeletons', () => {
    render(
      <div>
        <Chip tone="accent">Member</Chip>
        <Chip>Free</Chip>
        <Panel tone="plum" data-testid="panel">
          <StatCard label="Revenue" value="KES 1,000" />
          <Avatar name="@jane doe" />
        </Panel>
        <EmptyState title="Nothing here yet">Come back soon.</EmptyState>
        <Skeleton height={24} />
      </div>,
    )
    expect(screen.getByText('Member')).toHaveClass('pr-chip--accent')
    expect(screen.getByText('Free')).toHaveClass('pr-chip')
    expect(screen.getByTestId('panel')).toHaveClass('pr-panel', 'pr-panel--plum')
    expect(screen.getByText('Revenue')).toHaveClass('pr-stat-label')
    expect(screen.getByText('KES 1,000')).toHaveClass('pr-stat-value')
    expect(screen.getByText('JD')).toHaveClass('pr-avatar')
    expect(screen.getByRole('heading', { name: 'Nothing here yet' })).toBeInTheDocument()
  })

  it('renders a ruled table that stacks on phones inside its own scroll wrapper', () => {
    const { container } = render(
      <DataTable label="Payments">
        <thead>
          <tr>
            <th>Date</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td data-label="Date">Today</td>
            <td data-label="Amount">KES 100</td>
          </tr>
        </tbody>
      </DataTable>,
    )
    expect(screen.getByRole('table', { name: 'Payments' })).toHaveClass('pr-table', 'pr-table--stack')
    expect(container.querySelector('.pr-table-wrap')).not.toBeNull()
  })

  it('keeps a visible focus outline for interactive primitives', () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:/)
    expect(css).toMatch(/outline-offset/)
  })
})
