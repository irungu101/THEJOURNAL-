import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import AnnouncementBanner from '../components/common/AnnouncementBanner'
import QalaDeskWidget from '../components/common/QalaDeskWidget'
import SiteFooter from '../components/common/SiteFooter'
import SiteHeader from '../components/common/SiteHeader'
import { ParticipationGateProvider } from '../features/auth/ParticipationGate'
import { SiteSettingsProvider } from '../features/site/SiteSettingsContext'
import { installIdlePrefetch } from '../lib/routePrefetch'

function SiteLayout() {
  useEffect(() => installIdlePrefetch(), [])

  return (
    <SiteSettingsProvider>
      <ParticipationGateProvider>
        <QalaDeskWidget />
        <div className="site-shell">
          <AnnouncementBanner />
          <SiteHeader />
          <main className="page-main">
            <Outlet />
          </main>
          <SiteFooter />
        </div>
      </ParticipationGateProvider>
    </SiteSettingsProvider>
  )
}

export default SiteLayout
