import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Photo from './Photo'

describe('Photo', () => {
  it('uses fixed aspect-ratio classes for each ratio', () => {
    const { container, rerender } = render(<Photo alt="A street" ratio="cover" src="/a.jpg" />)
    expect(container.querySelector('.photo')).toHaveClass('photo--cover')
    rerender(<Photo alt="A street" ratio="card" src="/a.jpg" />)
    expect(container.querySelector('.photo')).toHaveClass('photo--card')
    rerender(<Photo alt="A street" ratio="portrait" src="/a.jpg" />)
    expect(container.querySelector('.photo')).toHaveClass('photo--portrait')
    rerender(<Photo alt="A street" ratio="thumbnail" src="/a.jpg" />)
    expect(container.querySelector('.photo')).toHaveClass('photo--thumbnail')
    rerender(<Photo alt="A street" ratio="hero" src="/a.jpg" />)
    expect(container.querySelector('.photo')).toHaveClass('photo--hero')
  })

  it('renders explicit dimensions, async decoding, cover position and lazy loading by default', () => {
    render(<Photo alt="Morning in Nairobi" height={800} src="/a.jpg" width={1200} />)
    const img = screen.getByAltText('Morning in Nairobi')
    expect(img).toHaveAttribute('width', '1200')
    expect(img).toHaveAttribute('height', '800')
    expect(img).toHaveAttribute('decoding', 'async')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveStyle({ objectPosition: '50% 30%' })
  })

  it('supports one eager, high-priority image above the fold', () => {
    render(<Photo alt="Cover" fetchPriority="high" loading="eager" ratio="cover" src="/a.jpg" />)
    const img = screen.getByAltText('Cover')
    expect(img).toHaveAttribute('loading', 'eager')
    expect(img).toHaveAttribute('fetchpriority', 'high')
  })

  it('shows a calm serif fallback tile when the image fails', () => {
    const { container } = render(
      <Photo alt="Market scene" fallbackTitle="The market at dawn" src="/missing.jpg" />,
    )
    fireEvent.error(screen.getByAltText('Market scene'))
    expect(screen.queryByAltText('Market scene')).toBeNull()
    const tile = container.querySelector('.photo-fallback')
    expect(tile).not.toBeNull()
    expect(tile).toHaveTextContent('The market at dawn')
    expect(container.querySelector('.photo-fallback-title')).not.toBeNull()
  })

  it('uses the alt text on the fallback when no title is given', () => {
    const { container } = render(<Photo alt="A portrait" src="" />)
    expect(container.querySelector('.photo-fallback')).toHaveTextContent('A portrait')
  })

  it('renders caption and credit in small meta text under the image', () => {
    render(
      <Photo
        alt="A café"
        caption="Downtown Nairobi, late afternoon."
        credit="Photo by Editorial Staff"
        src="/a.jpg"
      />,
    )
    expect(screen.getByText('Downtown Nairobi, late afternoon.')).toBeInTheDocument()
    expect(screen.getByText('Photo by Editorial Staff')).toBeInTheDocument()
  })

  it('adds the dark gradient overlay only behind overlaid text', () => {
    const { container, rerender } = render(<Photo alt="A street" src="/a.jpg" />)
    expect(container.querySelector('.photo-overlay')).toBeNull()
    rerender(
      <Photo
        alt="A street"
        overlayKicker="Stories"
        overlayTitle="Here"
        src="/a.jpg"
      />,
    )
    const overlay = container.querySelector('.photo-overlay')
    expect(overlay).not.toBeNull()
    expect(overlay).toHaveTextContent('Here')
    expect(overlay?.querySelector('.photo-overlay-title')).not.toBeNull()
  })
})
