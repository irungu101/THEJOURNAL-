import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import AnnouncementBanner from '../components/common/AnnouncementBanner'
import QalaDeskWidget from '../components/common/QalaDeskWidget'
import SiteFooter from '../components/common/SiteFooter'
import SiteHeader from '../components/common/SiteHeader'
import { ParticipationGateProvider } from '../features/auth/ParticipationGate'
import { ReaderAccessProvider } from '../features/articles/ReaderAccessContext'
import { SiteSettingsProvider } from '../features/site/SiteSettingsContext'
import { CurrencyProvider } from '../features/currency/CurrencyContext'
import { installIdlePrefetch } from '../lib/routePrefetch'

function SiteLayout() {
  useEffect(() => installIdlePrefetch(), [])

  return (
    <SiteSettingsProvider>
      <CurrencyProvider>
        <ReaderAccessProvider>
          <ParticipationGateProvider>
            <QalaDeskWidget />
            <a className="skip-link" href="#main-content">
              Skip to main content
            </a>
            <div className="site-shell">
              <AnnouncementBanner />
              <SiteHeader />
              <main className="page-main" id="main-content" tabIndex={-1}>
                <Outlet />
              </main>
              <SiteFooter />
            </div>
          </ParticipationGateProvider>
        </ReaderAccessProvider>
      </CurrencyProvider>
    </SiteSettingsProvider>
  )
}

export default SiteLayout
