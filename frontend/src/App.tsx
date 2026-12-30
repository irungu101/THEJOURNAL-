import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './App.css'
import './AppAdditions.css'
import RouteScrollManager from './components/common/RouteScrollManager'
import ErrorBoundary from './components/common/ErrorBoundary'
import WakingNotice from './components/common/WakingNotice'
import SiteLayout from './layouts/SiteLayout'
import StudioLayout from './layouts/StudioLayout'
import { AuthProvider } from './features/auth/AuthContext'
import { CartSync } from './features/cart/CartContext'
import RequireAuth from './features/auth/RequireAuth'
import { RequireUsername } from './features/auth/RequireUsername'
import TwoFactorGate from './features/auth/TwoFactorGate'
import RequireStudioManager from './features/auth/RequireStudioManager'
import PlaceholderPage from './pages/PlaceholderPage'

const AboutPage = lazy(() => import('./pages/AboutPage'))
const ContactPage = lazy(() => import('./pages/ContactPage'))
const CartPage = lazy(() => import('./pages/CartPage'))
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'))
const OrderReceiptPage = lazy(() => import('./pages/OrderReceiptPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const StudioRewardsPage = lazy(() => import('./pages/StudioRewardsPage'))
const TicketPage = lazy(() => import('./pages/TicketPage'))
const StudioEventCheckInPage = lazy(() => import('./pages/StudioEventCheckInPage'))
const StudioScanPage = lazy(() => import('./pages/StudioScanPage'))
const VerifyPage = lazy(() => import('./pages/VerifyPage'))
const AccountActionPage = lazy(() => import('./pages/AccountActionPage'))
const ArticleDetailPage = lazy(() => import('./pages/ArticleDetailPage'))
const ArticlePaymentReturnPage = lazy(() => import('./pages/ArticlePaymentReturnPage'))
const CommercePaymentReturnPage = lazy(() => import('./pages/CommercePaymentReturnPage'))
const ArticlesPage = lazy(() => import('./pages/ArticlesPage'))
const CommunityPage = lazy(() => import('./pages/CommunityPage'))
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'))
const HomePage = lazy(() => import('./pages/HomePage'))
const ReaderAuthPage = lazy(() => import('./pages/ReaderAuthPage'))
const ReaderAccountPage = lazy(() => import('./pages/ReaderAccountPage'))
const MembershipPage = lazy(() => import('./pages/MembershipPage'))
const MembershipPaymentReturnPage = lazy(() => import('./pages/MembershipPaymentReturnPage'))
const NewsletterActionPage = lazy(() => import('./pages/NewsletterActionPage'))
const StudioNewsletterPage = lazy(() => import('./pages/StudioNewsletterPage'))
const StudioMessagesPage = lazy(() => import('./pages/StudioMessagesPage'))
const StudioSectionPage = lazy(() => import('./pages/StudioSectionPage'))
const StudioSettingsPage = lazy(() => import('./pages/StudioSettingsPage'))
const StudioHomepagePage = lazy(() => import('./pages/StudioHomepagePage'))
const StudioOrganisePage = lazy(() => import('./pages/StudioOrganisePage'))
const StudioSecurityLogPage = lazy(() => import('./pages/StudioSecurityLogPage'))
const StudioEventsPage = lazy(() => import('./pages/StudioEventsPage'))
const StudioEventFormPage = lazy(() => import('./pages/StudioEventFormPage'))
const EventsPage = lazy(() => import('./pages/EventsPage'))
const EventDetailPage = lazy(() => import('./pages/EventDetailPage'))
const StudioProductsPage = lazy(() => import('./pages/StudioProductsPage'))
const StudioProductFormPage = lazy(() => import('./pages/StudioProductFormPage'))
const StudioShopOrdersPage = lazy(() => import('./pages/StudioShopOrdersPage'))
const StudioCollectOrderPage = lazy(() => import('./pages/StudioCollectOrderPage'))
const StudioShopOrderDetailPage = lazy(() => import('./pages/StudioShopOrderDetailPage'))
const StudioShopSettingsPage = lazy(() => import('./pages/StudioShopSettingsPage'))
const ProductsPage = lazy(() => import('./pages/ProductsPage'))
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage'))
const StudioArticlesPage = lazy(() => import('./pages/StudioArticlesPage'))
const StudioArticleFormPage = lazy(() => import('./pages/StudioArticleFormPage'))
const StudioMembershipsPage = lazy(() => import('./pages/StudioMembershipsPage'))
const StudioTransactionsPage = lazy(() => import('./pages/StudioTransactionsPage'))
const StudioFinancePage = lazy(() => import('./pages/StudioFinancePage'))
const StudioPromotionsPage = lazy(() => import('./pages/StudioPromotionsPage'))
const OffersPage = lazy(() => import('./pages/OffersPage'))
const StudioDashboardPage = lazy(() => import('./pages/StudioDashboardPage'))
const StudioReadersPage = lazy(() => import('./pages/StudioReadersPage'))
const StudioAccountActionsLogPage = lazy(() =>
  import('./pages/StudioAccountActionsLogPage'),
)
const StudioTeamPage = lazy(() => import('./pages/StudioTeamPage'))
const StudioCommunityPage = lazy(() => import('./pages/StudioCommunityPage'))
const TermsOfServicePage = lazy(() =>
  import('./pages/LegalPages').then((module) => ({ default: module.TermsOfServicePage })),
)
const PrivacyPolicyPage = lazy(() =>
  import('./pages/LegalPages').then((module) => ({ default: module.PrivacyPolicyPage })),
)
const RefundPolicyPage = lazy(() =>
  import('./pages/LegalPages').then((module) => ({ default: module.RefundPolicyPage })),
)
const ChooseUsernamePage = lazy(() => import('./pages/ChooseUsernamePage'))
const CommunityGuidelinesPage = lazy(() =>
  import('./pages/LegalPages').then((module) => ({ default: module.CommunityGuidelinesPage })),
)
const StudioReaderDetailRoute = lazy(() =>
  import('./pages/StudioReadersPage').then((module) => ({
    default: module.StudioReaderDetailRoute,
  })),
)

function RouteLoading() {
  return (
    <div className="route-loading" role="status">
      <span />
      <span />
      <span />
      <p>Loading…</p>
    </div>
  )
}

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <RouteScrollManager />
        <WakingNotice />
        <AuthProvider>
          <CartSync />
          <TwoFactorGate>
          <Suspense fallback={<RouteLoading />}>
            <Routes>
              <Route element={<RequireStudioManager />}>
                <Route element={<StudioLayout />} path="/studio">
                  <Route element={<StudioDashboardPage />} index />
                  <Route element={<StudioArticlesPage />} path="articles" />
                  <Route element={<StudioOrganisePage />} path="articles/organise" />
                  <Route element={<StudioArticleFormPage />} path="articles/new" />
                  <Route element={<StudioArticleFormPage />} path="articles/:id/edit" />
                  <Route element={<StudioMembershipsPage />} path="memberships" />
                  <Route element={<StudioTransactionsPage />} path="transactions" />
                  <Route element={<StudioFinancePage />} path="finance" />
                  <Route element={<StudioReadersPage />} path="readers" />
                  <Route element={<StudioReaderDetailRoute />} path="readers/:readerId" />
                  <Route element={<StudioAccountActionsLogPage />} path="account-actions" />
                  <Route element={<StudioCommunityPage />} path="community" />
                  <Route element={<StudioRewardsPage />} path="rewards" />
                  <Route element={<StudioEventCheckInPage />} path="events/:eventId/checkin" />
                  <Route element={<StudioScanPage />} path="scan" />
                  <Route element={<Navigate replace to="/studio" />} path="demo" />
                  <Route element={<StudioSecurityLogPage />} path="security" />
                  <Route element={<StudioTeamPage />} path="team" />
                  <Route element={<StudioNewsletterPage />} path="newsletter" />
                  <Route element={<StudioMessagesPage />} path="messages" />
                  <Route element={<StudioEventsPage />} path="events" />
                  <Route element={<StudioEventFormPage />} path="events/new" />
                  <Route element={<StudioEventFormPage />} path="events/:id/edit" />
                  <Route element={<StudioProductsPage />} path="products" />
                  <Route element={<StudioProductFormPage />} path="products/new" />
                  <Route element={<StudioProductFormPage />} path="products/:id/edit" />
                  <Route element={<StudioShopOrdersPage />} path="shop" />
                  <Route element={<StudioShopOrdersPage />} path="shop/orders" />
                  <Route element={<StudioShopOrderDetailPage />} path="shop/orders/:orderId" />
                  <Route element={<StudioCollectOrderPage />} path="shop/collect" />
                  <Route element={<StudioShopSettingsPage />} path="shop/settings" />
                  <Route element={<StudioPromotionsPage />} path="promotions" />
                  <Route element={<StudioSectionPage section="coming-soon" />} path="sponsorships" />
                  <Route element={<StudioSectionPage section="coming-soon" />} path="analytics" />
                  <Route element={<StudioSettingsPage />} path="settings" />
                  <Route element={<StudioHomepagePage />} path="homepage" />
                  <Route element={<StudioSectionPage section="unavailable" />} path="*" />
                </Route>
              </Route>
              <Route element={<SiteLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/articles" element={<ArticlesPage />} />
                <Route path="/articles/:slug" element={<ArticleDetailPage />} />
                <Route path="/events" element={<EventsPage />} />
                <Route path="/events/:slug" element={<EventDetailPage />} />
                <Route path="/products" element={<ProductsPage />} />
                <Route path="/products/:slug" element={<ProductDetailPage />} />
                <Route path="/cart" element={<CartPage />} />
                <Route path="/offers" element={<OffersPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/contact" element={<ContactPage />} />
                <Route path="/community" element={<RequireUsername><CommunityPage /></RequireUsername>} />
                <Route path="/membership" element={<MembershipPage />} />
                <Route path="/login" element={<ReaderAuthPage mode="login" />} />
                <Route path="/register" element={<ReaderAuthPage mode="register" />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/verify/:code" element={<VerifyPage />} />
                <Route
                  path="/newsletter/confirm"
                  element={<NewsletterActionPage action="confirm" />}
                />
                <Route
                  path="/newsletter/unsubscribe"
                  element={<NewsletterActionPage action="unsubscribe" />}
                />
                <Route path="/reset-password" element={<AccountActionPage action="reset" />} />
                <Route path="/setup-account" element={<AccountActionPage action="setup" />} />
                <Route path="/terms-of-service" element={<TermsOfServicePage />} />
                <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
                <Route path="/refund-policy" element={<RefundPolicyPage />} />
                <Route path="/community-guidelines" element={<CommunityGuidelinesPage />} />
                <Route element={<RequireAuth />}>
                  <Route path="/choose-username" element={<ChooseUsernamePage />} />
                  <Route path="/account" element={<RequireUsername><ReaderAccountPage /></RequireUsername>} />
                  <Route path="/checkout" element={<RequireUsername><CheckoutPage /></RequireUsername>} />
                  <Route path="/orders/:orderId" element={<OrderReceiptPage />} />
                  <Route path="/notifications" element={<NotificationsPage />} />
                  <Route path="/tickets/:ticketId" element={<TicketPage />} />
                  <Route
                    path="/membership/payment/return"
                    element={<MembershipPaymentReturnPage />}
                  />
                  <Route
                    path="/article-payment/return"
                    element={<ArticlePaymentReturnPage />}
                  />
                  <Route
                    path="/product-payment/return"
                    element={<CommercePaymentReturnPage kind="product" />}
                  />
                  <Route
                    path="/event-payment/return"
                    element={<CommercePaymentReturnPage kind="event" />}
                  />
                </Route>
                <Route
                  path="*"
                  element={
                    <PlaceholderPage
                      eyebrow="Page not found"
                      title="This page wandered off."
                      description="The page you're looking for may have moved, or it may not be here yet."
                      actionLabel="Return home"
                      actionTo="/"
                    />
                  }
                />
              </Route>
            </Routes>
          </Suspense>
          </TwoFactorGate>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  )
}

export default App
