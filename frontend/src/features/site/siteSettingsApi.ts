import { getJson, patchJson } from '../auth/apiClient'

export interface PublicSiteSettings {
  siteName: string
  tagline: string
  eventsEnabled: boolean
  shopEnabled: boolean
  googleEnabled: boolean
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
  updated_at: string
}

export const defaultSiteSettings: PublicSiteSettings = {
  siteName: 'The Journal',
  tagline: 'A space for the in-between',
  eventsEnabled: true,
  shopEnabled: true,
  googleEnabled: false,
  announcement: { active: false, text: '', link: '' },
}

export const siteSettingsApi = {
  getPublic(): Promise<PublicSiteSettings> {
    return getJson<PublicSiteSettings>('/site/settings/')
  },
  getStudio(): Promise<StudioSiteSettings> {
    return getJson<StudioSiteSettings>('/studio/settings/')
  },
  updateStudio(data: Partial<StudioSiteSettings>): Promise<StudioSiteSettings> {
    return patchJson<StudioSiteSettings>('/studio/settings/', data)
  },
}
