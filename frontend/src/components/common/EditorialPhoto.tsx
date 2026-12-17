import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { EditorialPhoto as EditorialPhotoData } from '../../types/article'

interface EditorialPhotoProps {
  photo: EditorialPhotoData
  className: string
  sizes: string
  loading?: 'eager' | 'lazy'
  fetchPriority?: 'high' | 'low' | 'auto'
  linkTo?: string
  linkLabel?: string
  caption?: string
}

function EditorialPhoto({
  photo,
  className,
  sizes,
  loading = 'lazy',
  fetchPriority,
  linkTo,
  linkLabel,
  caption,
}: EditorialPhotoProps) {
  const [usingFallback, setUsingFallback] = useState(false)
  const [fallbackUnavailable, setFallbackUnavailable] = useState(false)
  const displayedPhoto = usingFallback ? photo.fallback : photo

  function handleImageError() {
    if (usingFallback) {
      setFallbackUnavailable(true)
    } else {
      setUsingFallback(true)
    }
  }

  const image = fallbackUnavailable ? (
    <span className="photo-unavailable" role="status">
      Photograph temporarily unavailable
    </span>
  ) : (
    <img
      alt={displayedPhoto.alt}
      decoding="async"
      fetchPriority={fetchPriority}
      height={displayedPhoto.height}
      loading={loading}
      onError={handleImageError}
      sizes={sizes}
      src={displayedPhoto.src}
      srcSet={displayedPhoto.srcSet}
      style={{ objectPosition: displayedPhoto.objectPosition }}
      width={displayedPhoto.width}
    />
  )

  return (
    <figure className={`editorial-photo ${className}`}>
      {linkTo ? (
        <Link
          aria-label={linkLabel ?? displayedPhoto.alt}
          className="editorial-photo-link"
          to={linkTo}
        >
          {image}
        </Link>
      ) : (
        image
      )}
      <figcaption className="photo-credit">
        {caption && <span className="photo-caption">{caption}</span>}
        <span>
          Photo by{' '}
          <a
            href={displayedPhoto.photographerUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {displayedPhoto.photographer}
          </a>
          {' · '}
          <a
            href={displayedPhoto.sourceUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            Pexels
          </a>
        </span>
      </figcaption>
    </figure>
  )
}

export default EditorialPhoto
