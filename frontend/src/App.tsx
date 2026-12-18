import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './App.css'
import RouteScrollManager from './components/common/RouteScrollManager'
import SiteLayout from './layouts/SiteLayout'
import AboutPage from './pages/AboutPage'
import AccountActionPage from './pages/AccountActionPage'
import ArticleDetailPage from './pages/ArticleDetailPage'
import ArticlePaymentReturnPage from './pages/ArticlePaymentReturnPage'
import CommercePaymentReturnPage from './pages/CommercePaymentReturnPage'
import ArticlesPage from './pages/ArticlesPage'
import CommunityPage from './pages/CommunityPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import HomePage from './pages/HomePage'
import PlaceholderPage from './pages/PlaceholderPage'
import ReaderAuthPage from './pages/ReaderAuthPage'
import ReaderAccountPage from './pages/ReaderAccountPage'
import MembershipPage from './pages/MembershipPage'
import MembershipPaymentReturnPage from './pages/MembershipPaymentReturnPage'
import NewsletterActionPage from './pages/NewsletterActionPage'
import { AuthProvider } from './features/auth/AuthContext'
import RequireAuth from './features/auth/RequireAuth'
import RequireStudioManager from './features/auth/RequireStudioManager'
import StudioLayout from './layouts/StudioLayout'
import StudioSectionPage from './pages/StudioSectionPage'
import StudioEventsPage from './pages/StudioEventsPage'
import StudioEventFormPage from './pages/StudioEventFormPage'
import EventsPage from './pages/EventsPage'
import EventDetailPage from './pages/EventDetailPage'
import StudioProductsPage from './pages/StudioProductsPage'
import StudioProductFormPage from './pages/StudioProductFormPage'
import ProductsPage from './pages/ProductsPage'
import ProductDetailPage from './pages/ProductDetailPage'
import StudioArticlesPage from './pages/StudioArticlesPage'
import StudioArticleFormPage from './pages/StudioArticleFormPage'
import StudioMembershipsPage from './pages/StudioMembershipsPage'
import StudioTransactionsPage from './pages/StudioTransactionsPage'
import StudioFinancePage from './pages/StudioFinancePage'
import StudioPromotionsPage from './pages/StudioPromotionsPage'
import OffersPage from './pages/OffersPage'
import StudioDashboardPage from './pages/StudioDashboardPage'
import StudioReadersPage, { StudioReaderDetailRoute } from './pages/StudioReadersPage'
import StudioCommunityPage from './pages/StudioCommunityPage'

function App() {
  return (
    <BrowserRouter>
      <RouteScrollManager />
      <AuthProvider>
        <Routes>
          <Route element={<RequireStudioManager />}>
            <Route element={<StudioLayout />} path="/studio">
              <Route
                element={<StudioDashboardPage />}
                index
              />
              <Route element={<StudioArticlesPage />} path="articles" />
              <Route element={<StudioArticleFormPage />} path="articles/new" />
              <Route
                element={<StudioArticleFormPage />}
                path="articles/:id/edit"
              />
              <Route element={<StudioMembershipsPage />} path="memberships" />
              <Route element={<StudioTransactionsPage />} path="transactions" />
              <Route element={<StudioFinancePage />} path="finance" />
              <Route
                element={<StudioReadersPage />}
                path="readers"
              />
              <Route
                element={<StudioReaderDetailRoute />}
                path="readers/:readerId"
              />
              <Route element={<StudioCommunityPage />} path="community" />
              <Route
                element={<StudioSectionPage section="coming-soon" />}
                path="newsletter"
              />
              <Route element={<StudioEventsPage />} path="events" />
              <Route element={<StudioEventFormPage />} path="events/new" />
              <Route
                element={<StudioEventFormPage />}
                path="events/:id/edit"
              />
              <Route element={<StudioProductsPage />} path="products" />
              <Route
                element={<StudioProductFormPage />}
                path="products/new"
              />
              <Route
                element={<StudioProductFormPage />}
                path="products/:id/edit"
              />
              <Route element={<StudioPromotionsPage />} path="promotions" />
              <Route
                element={<StudioSectionPage section="coming-soon" />}
                path="sponsorships"
              />
              <Route
                element={<StudioSectionPage section="coming-soon" />}
                path="analytics"
              />
              <Route
                element={<StudioSectionPage section="coming-soon" />}
                path="settings"
              />
              <Route
                element={<StudioSectionPage section="unavailable" />}
                path="*"
              />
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
            <Route path="/offers" element={<OffersPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/community" element={<CommunityPage />} />
            <Route path="/membership" element={<MembershipPage />} />
            <Route path="/login" element={<ReaderAuthPage mode="login" />} />
            <Route
              path="/register"
              element={<ReaderAuthPage mode="register" />}
            />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route
              path="/newsletter/confirm"
              element={<NewsletterActionPage action="confirm" />}
            />
            <Route
              path="/newsletter/unsubscribe"
              element={<NewsletterActionPage action="unsubscribe" />}
            />
            <Route
              path="/reset-password"
              element={<AccountActionPage action="reset" />}
            />
            <Route
              path="/setup-account"
              element={<AccountActionPage action="setup" />}
            />
            <Route element={<RequireAuth />}>
              <Route path="/account" element={<ReaderAccountPage />} />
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
              path="/terms-of-service"
              element={(
                <PlaceholderPage
                  eyebrow="Legal information"
                  title="Terms of Service"
                  description="Completed purchases are generally final and non-refundable, subject to applicable law and exceptional circumstances. Paid article access, digital products, event tickets and memberships follow the stated delivery, cancellation and expiry conditions. Membership purchases are one-time payments for a defined 30-day period and are not automatic recurring subscriptions."
                  actionLabel="Back to registration"
                  actionTo="/register"
                />
              )}
            />
            <Route
              path="/privacy-policy"
              element={(
                <PlaceholderPage
                  eyebrow="Legal information"
                  title="Privacy Policy"
                  description="The policy is being prepared. Reader authentication uses a server-managed session cookie; passwords and session identifiers are not stored in browser storage."
                  actionLabel="Back to registration"
                  actionTo="/register"
                />
              )}
            />
            <Route
              path="*"
              element={(
                <PlaceholderPage
                  eyebrow="Page not found"
                  title="This page wandered off."
                  description="The page you're looking for may have moved, or it may not be here yet."
                  actionLabel="Return home"
                  actionTo="/"
                />
              )}
            />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App

