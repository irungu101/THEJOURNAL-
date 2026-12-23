import type { EditorialPhoto, PhotoAsset, ArticleCardData } from '../../types/article'
import type { ArticleListEntry, ArticleAccessType } from './articleTypes'
import { editorialPhotos } from './photos'

export function getArticlePhoto(
  featuredImageUrl?: string,
  imageCaption?: string,
  slug?: string,
): EditorialPhoto {
  if (featuredImageUrl && featuredImageUrl.trim()) {
    const url = featuredImageUrl.trim()
    const asset: PhotoAsset = {
      src: url,
      srcSet: `${url} 640w, ${url} 1280w`,
      alt: imageCaption || 'Article feature image',
      width: 1200,
      height: 800,
      photographer: 'Editorial Staff',
      photographerUrl: '#',
      sourceUrl: url,
    }
    return {
      ...asset,
      fallback: editorialPhotos.hero,
    }
  }

  const photoKeys: (keyof typeof editorialPhotos)[] = [
    'hero',
    'attention',
    'ownPace',
    'home',
    'conversations',
    'life',
    'differentViews',
  ]
  if (slug) {
    let hash = 0
    for (let i = 0; i < slug.length; i++) {
      hash = (hash << 5) - hash + slug.charCodeAt(i)
      hash |= 0
    }
    const index = Math.abs(hash) % photoKeys.length
    return editorialPhotos[photoKeys[index]]
  }
  return editorialPhotos.hero
}

export function toArticleCardData(entry: ArticleListEntry): ArticleCardData {
  const publishedAt = entry.published_at ?? entry.publishedAt ?? ''
  const readingTime = entry.reading_time_minutes ?? entry.readingTimeMinutes ?? 1
  const isFeatured = Boolean(entry.is_featured ?? entry.isFeatured)
  const accessType = (entry.access_type ?? entry.accessType ?? 'FREE') as ArticleAccessType
  const featuredImageUrl = entry.featured_image_url ?? entry.featuredImageUrl
  const imageCaption = entry.image_caption ?? entry.imageCaption
  const authorName =
    entry.author?.display_name?.trim() ||
    entry.author?.displayName?.trim() ||
    'The Journal'
  const categoryName = entry.category?.name ?? 'Politics & Governance'
  const tags = (entry.tags || []).map((t) => (typeof t === 'string' ? t : t.name))

  return {
    id: entry.id,
    slug: entry.slug,
    title: entry.title,
    excerpt: entry.subtitle || entry.preview_text || '',
    photo: getArticlePhoto(featuredImageUrl, imageCaption, entry.slug),
    category: categoryName,
    tags,
    author: authorName,
    publishedAt,
    readingTime,
    featured: isFeatured,
    access: {
      type: accessType,
    },
    price: entry.price ?? null,
    currency: entry.currency ?? 'KES',
  }
}

export function formatArticleDate(date: string): string {
  if (!date) return ''
  const parsedDate = date.includes('T')
    ? new Date(date)
    : new Date(`${date}T12:00:00`)
  if (isNaN(parsedDate.getTime())) return date
  return new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsedDate)
}
