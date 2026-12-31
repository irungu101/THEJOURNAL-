import { getJson, patchJson, postForm } from '../auth/apiClient'

export interface PublicSiteSettings {
  siteName: string
  tagline: string
  eventsEnabled: boolean
  shopEnabled: boolean
  communityEnabled?: boolean
  headline?: string
  paragraph?: string
  featuredSlug?: string
  homepageCategories?: string[]
  selectedWork?: Array<{
    title: string
    url: string
    description?: string
    image_url?: string
    order?: number
    active?: boolean
  }>
  seoTitle?: string
  seoDescription?: string
  seoImageUrl?: string
  creatorName?: string
  creatorBio?: string
  usdRateKes?: number
  usdMarkupPercent?: number
  usdDisplayEnabled?: boolean
  googleEnabled: boolean
  turnstileSiteKey?: string
  announcement: {
    active: boolean
    text: string
    link: string
  }
}

export interface StudioSiteSettings {
  site_name: string
  tagline: string
  events_enabled: boolean
  shop_enabled: boolean
  announcement_text: string
  announcement_link: string
  announcement_enabled: boolean
  announcement_end_at: string | null
  studio_banner_url: string
  creator_name?: string
  creator_bio?: string
  homepage_headline?: string
  homepage_paragraph?: string
  homepage_featured_slug?: string
  homepage_categories?: string[]
  selected_work?: Array<{
    title: string
    description?: string
    url: string
    image_url?: string
    order?: number
    active?: boolean
  }>
  seo_title?: string
  seo_description?: string
  seo_image_url?: string
  owner_notification_email: string
  usd_rate_kes?: string
  usd_markup_percent?: string
  usd_display_enabled?: boolean
  updated_at: string
}

export const defaultSiteSettings: PublicSiteSettings = {
  siteName: 'The Journal',
  tagline: 'A space for the in-between',
  eventsEnabled: true,
  shopEnabled: true,
  communityEnabled: true,
  creatorName: '',
  creatorBio: '',
  usdRateKes: 129,
  usdMarkupPercent: 20,
  usdDisplayEnabled: true,
  googleEnabled: false,
  turnstileSiteKey: '',
  announcement: { active: false, text: '', link: '' },
}

export const siteSettingsApi = {
  getPublic(): Promise<PublicSiteSettings> {
    return getJson<PublicSiteSettings>('/site/settings/', { cache: 'no-store' })
  },
  getStudio(): Promise<StudioSiteSettings> {
    return getJson<StudioSiteSettings>('/studio/settings/')
  },
  updateStudio(
    data: Partial<StudioSiteSettings> & { current_password?: string },
  ): Promise<StudioSiteSettings> {
    return patchJson<StudioSiteSettings>('/studio/settings/', data)
  },
  uploadStudioBanner(file: File): Promise<{ url: string }> {
    return siteSettingsApi.uploadStudioImage(file, 'studio-banner')
  },
  uploadStudioImage(file: File, kind: string): Promise<{ url: string }> {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('kind', kind)
    return postForm<{ url: string }>('/studio/uploads/image/', formData)
  },
}
