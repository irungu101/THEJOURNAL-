import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

export type PhotoRatio = 'cover' | 'card' | 'portrait' | 'thumbnail' | 'hero'

const ratioClass: Record<PhotoRatio, string> = {
  cover: 'photo--cover',
  card: 'photo--card',
  portrait: 'photo--portrait',
  thumbnail: 'photo--thumbnail',
  hero: 'photo--hero',
}

interface PhotoProps {
  src?: string | null
  srcSet?: string
  sizes?: string
  alt: string
  ratio?: PhotoRatio
  width?: number
  height?: number
  /** Text shown on the flat fallback tile. Defaults to the alt text. */
  fallbackTitle?: string
  /** Lazy below the fold; only the single above-the-fold image is eager. */
  loading?: 'lazy' | 'eager'
  fetchPriority?: 'high' | 'low' | 'auto'
  /** Small caption under the image. */
  caption?: string
  /** Credit line under the image. */
  credit?: string
  /** Overlay mode: title text over the photograph with a soft dark gradient. */
  overlayTitle?: string
  overlayKicker?: string
  overlayChildren?: ReactNode
  className?: string
  objectPosition?: string
}

/**
 * Shared photograph component. Fixed ratios, calm neutral stone tile while
 * loading, a flat serif fallback on error (never a coloured slab), and an
 * optional dark gradient ONLY behind overlaid text.
 */
function Photo({
  src,
  srcSet,
  sizes,
  alt,
  ratio = 'card',
  width,
  height,
  fallbackTitle,
  loading = 'lazy',
  fetchPriority,
  caption,
  credit,
  overlayTitle,
  overlayKicker,
  overlayChildren,
  className = '',
  objectPosition = '50% 30%',
}: PhotoProps) {
  const [failed, setFailed] = useState(false)
  const cleanSrc = (src ?? '').trim()
  const showFallback = failed || !cleanSrc
  const overlay = Boolean(overlayTitle || overlayChildren)
  const classes = ['photo', ratioClass[ratio], overlay ? 'photo--overlay' : '', className]
    .filter(Boolean)
    .join(' ')
  const style = { objectPosition } as CSSProperties
  const tileTitle = (fallbackTitle ?? alt ?? '').trim() || 'The Journal'

  return (
    <figure className={classes}>
      <div className="photo-frame">
        {showFallback ? (
          <div className="photo-fallback" role="img" aria-label={alt}>
            <span className="photo-fallback-title">{tileTitle}</span>
          </div>
        ) : (
          <img
            alt={alt}
            decoding="async"
            fetchPriority={fetchPriority}
            height={height ?? 800}
            loading={loading}
            onError={() => setFailed(true)}
            sizes={sizes}
            src={srcSet ? cleanSrc : cleanSrc || undefined}
            srcSet={srcSet || undefined}
            style={style}
            width={width ?? 1200}
          />
        )}
        {overlay && (
          <div className="photo-overlay">
            {overlayKicker && <span className="photo-overlay-kicker">{overlayKicker}</span>}
            {overlayTitle && <span className="photo-overlay-title">{overlayTitle}</span>}
            {overlayChildren}
          </div>
        )}
      </div>
      {(caption || credit) && (
        <figcaption className="photo-meta">
          {caption && <span className="photo-caption">{caption}</span>}
          {credit && <span className="photo-credit">{credit}</span>}
        </figcaption>
      )}
    </figure>
  )
}

export default Photo
