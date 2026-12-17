import { Outlet } from 'react-router-dom'
import QalaDeskWidget from '../components/common/QalaDeskWidget'
import SiteFooter from '../components/common/SiteFooter'
import SiteHeader from '../components/common/SiteHeader'
import { ParticipationGateProvider } from '../features/auth/ParticipationGate'

function SiteLayout() {
  return (
    <ParticipationGateProvider>
      <QalaDeskWidget />
      <div className="site-shell">
        <SiteHeader />
        <main className="page-main">
          <Outlet />
        </main>
        <SiteFooter />
      </div>
    </ParticipationGateProvider>
  )
}

export default SiteLayout
