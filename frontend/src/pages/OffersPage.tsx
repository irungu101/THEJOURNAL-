import { ChevronLeft, ChevronRight, LoaderCircle, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import PublicPromotionCard from '../components/common/PublicPromotionCard'
import { usePublicPromotions } from '../features/promotions/promotionQueries'
import { usePageMeta } from '../hooks/usePageMeta'
import './OffersPage.css'

function OffersPage() {
  usePageMeta('Offers — The Journal', 'Books, events and other creator-owned offerings from The Journal.')
  const [page, setPage] = useState(1)
  const promotionsQuery = usePublicPromotions('OFFERS', true, page)
  const promotions = promotionsQuery.data?.results ?? []

  return (
    <main className="offers-page">
      <section aria-labelledby="offers-title" className="offers-intro">
        <span className="eyebrow">From the creator</span>
        <h1 id="offers-title">Books, events and other offerings.</h1>
        <p>
          A considered collection of creator-owned work and opportunities.
          Sponsorship campaigns and payment processing are not part of this page.
        </p>
      </section>

      {promotionsQuery.isLoading ? (
        <div className="offers-state" role="status">
          <LoaderCircle aria-hidden="true" className="offers-spin" size={22} />
          Loading current offers…
        </div>
      ) : promotionsQuery.isError ? (
        <div className="offers-state is-error" role="alert">
          <h2>Offers could not be loaded.</h2>
          <p>Please try again shortly.</p>
          <button
            className="offers-retry"
            disabled={promotionsQuery.isFetching}
            onClick={() => void promotionsQuery.refetch()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Try again
          </button>
        </div>
      ) : promotions.length === 0 ? (
        <div className="offers-state">
          <h2>There are no current offers.</h2>
          <p>New books, events and other offerings will appear here when available.</p>
        </div>
      ) : (
        <>
          <section aria-label="Current creator offers" className="offers-list">
            {promotions.map((promotion) => (
              <PublicPromotionCard key={promotion.id} promotion={promotion} />
            ))}
          </section>
          {promotionsQuery.data && (
            <nav aria-label="Offer pages" className="offers-pagination">
              <button
                disabled={!promotionsQuery.data.previous || promotionsQuery.isFetching}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                type="button"
              >
                <ChevronLeft aria-hidden="true" size={16} /> Previous
              </button>
              <span>
                Page {page} of {Math.max(1, Math.ceil(promotionsQuery.data.count / 20))}
              </span>
              <button
                disabled={!promotionsQuery.data.next || promotionsQuery.isFetching}
                onClick={() => setPage((current) => current + 1)}
                type="button"
              >
                Next <ChevronRight aria-hidden="true" size={16} />
              </button>
            </nav>
          )}
        </>
      )}
    </main>
  )
}

export default OffersPage
