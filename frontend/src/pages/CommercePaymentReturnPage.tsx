import { ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import { useVerifyEventTicket } from '../features/events/eventQueries'
import { getPaymentReference } from '../features/memberships/paymentReturn'
import { PaymentHoldingPanel } from '../features/memberships/PaymentHoldingPanel'
import { usePaymentAutoRetry } from '../features/memberships/usePaymentAutoRetry'
import { useVerifyProductOrder } from '../features/products/productQueries'
import type { ProductOrderVerification } from '../features/products/productTypes'
import type { EventTicketVerification } from '../features/events/eventTypes'
import './MembershipExperience.css'

function formatAmount(amount: string, currency: string) {
  const value = Number(amount)
  if (!Number.isFinite(value)) return `${currency} ${amount}`
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value)
  } catch {
    return `${currency} ${value.toFixed(2)}`
  }
}

function ProductReturnContent({ data }: { data?: ProductOrderVerification }) {
  const order = data?.order
  if (data?.status !== 'successful' || !order) return null
  return (
    <>
      <CheckCircle2 size={26} aria-hidden="true" />
      <span className="eyebrow">Payment confirmed</span>
      <h1>Your order is confirmed.</h1>
      <p>
        {order.productName} · Quantity {order.quantity} · Total{' '}
        {formatAmount(order.amount, order.currency)}
      </p>
      {order.productType === 'DIGITAL' && order.digitalDeliveryUrl && (
        <a
          className="button button-primary"
          href={order.digitalDeliveryUrl}
          rel="noreferrer"
          target="_blank"
        >
          Open your digital product <ArrowRight size={15} aria-hidden="true" />
        </a>
      )}
      {order.productType === 'PHYSICAL' && (
        <p>
          The publication will arrange delivery using the address in your order.
          Shipping and tracking are managed manually.
        </p>
      )}
      <Link className="text-link" to="/account#product-orders">
        View your product orders
      </Link>
    </>
  )
}

function EventReturnContent({ data }: { data?: EventTicketVerification }) {
  const order = data?.order
  if (data?.status !== 'successful' || !order) return null
  return (
    <>
      <CheckCircle2 size={26} aria-hidden="true" />
      <span className="eyebrow">Payment confirmed</span>
      <h1>Your tickets are issued.</h1>
      <p>
        {order.eventTitle} · {order.ticketTypeName} · Quantity {order.quantity} · Total{' '}
        {formatAmount(order.amount, order.currency)}
      </p>
      <ul>
        {order.tickets.map((ticket) => (
          <li key={ticket.id}>
            <code>{ticket.code}</code> — {ticket.holderName}
          </li>
        ))}
      </ul>
      <Link className="text-link" to="/account#event-tickets">
        View your tickets
      </Link>
    </>
  )
}

function CommercePaymentReturnPage({ kind }: { kind: 'product' | 'event' }) {
  const { user } = useAuth()
  const location = useLocation()
  const reference = getPaymentReference(location.search)
  const readerId = user?.role === 'READER' ? user.id : undefined
  const productVerification = useVerifyProductOrder(readerId)
  const eventVerification = useVerifyEventTicket(readerId)
  const active = kind === 'product' ? productVerification : eventVerification
  const { mutateAsync: verify } = active
  const { exhausted, checking, checkAgain } = usePaymentAutoRetry({
    reference: reference || '',
    readerId,
    verify: verify as (reference: string) => Promise<{ status?: string } | undefined>,
    terminalStatuses: [400, 402, 404, 409],
  })

  let returnPath = `${location.pathname}${location.search}${location.hash}`
  if (!returnPath.startsWith('/')) {
    returnPath = kind === 'product' ? '/product-payment/return' : '/event-payment/return'
  }
  const accountHash = kind === 'product' ? '#product-orders' : '#event-tickets'

  if (!user) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Sign in to check your payment</h1>
          <p>
            Order status and entitlements can only be checked from the reader
            account that started checkout.
          </p>
          <Link className="button button-primary" to={getAuthPath('/login', returnPath)}>
            Log in <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      </main>
    )
  }

  if (user.role !== 'READER') {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Reader account required</h1>
          <p>This payment can only be verified by the reader account that initiated it.</p>
          <Link className="text-link" to={kind === 'product' ? '/products' : '/events'}>
            Return to the publication
          </Link>
        </section>
      </main>
    )
  }

  if (!reference) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="alert">
          <XCircle size={25} aria-hidden="true" />
          <h1>Payment reference missing</h1>
          <p>
            We could not verify a payment without a valid reference. No order or
            ticket has been activated by this page.
          </p>
          <Link className="button button-outline" to={`/account${accountHash}`}>
            View your account
          </Link>
        </section>
      </main>
    )
  }

  if (active.isIdle || active.isPending) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="status">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Confirming your payment…</h1>
          <p>We are checking your payment with Paystack. This can take a few seconds.</p>
        </section>
      </main>
    )
  }

  if (exhausted && active.data?.status !== 'successful') {
    return (
      <PaymentHoldingPanel
        checking={checking}
        onCheckAgain={() => void checkAgain()}
        reference={reference}
      />
    )
  }

  if (active.isError) {
    const status = active.error instanceof ApiError ? active.error.status : undefined
    const terminal = [400, 402, 404, 409].includes(status ?? -1)
    if (!terminal) {
      return (
        <main className="membership-return-page">
          <section className="membership-return-panel" role="status">
            <Clock3 size={25} aria-hidden="true" />
            <h1>Confirming your payment…</h1>
            <p>We are checking your payment with Paystack. This can take a few seconds.</p>
          </section>
        </main>
      )
    }
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="alert">
          <XCircle size={25} aria-hidden="true" />
          <h1>Payment was not completed</h1>
          <p>
            This payment was not confirmed, so your order or tickets have not been activated.
            No money was kept for an unconfirmed payment. You can try again from the shop or events page.
          </p>
          <Link className="text-link" to={`/account${accountHash}`}>
            View your account
          </Link>
        </section>
      </main>
    )
  }

  if (active.data?.status === 'pending') {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="status">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Confirming your payment…</h1>
          <p>We are checking your payment with Paystack. This can take a few seconds.</p>
        </section>
      </main>
    )
  }

  if (active.data?.status !== 'successful') {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="alert">
          <XCircle size={25} aria-hidden="true" />
          <h1>Payment was not confirmed</h1>
          <p>Your order or tickets have not been activated.</p>
          <Link className="text-link" to={`/account${accountHash}`}>
            View your account
          </Link>
        </section>
      </main>
    )
  }

  return (
    <main className="membership-return-page">
      <section className="membership-return-panel membership-return-success">
        {kind === 'product' ? (
          <ProductReturnContent
            data={productVerification.data as ProductOrderVerification | undefined}
          />
        ) : (
          <EventReturnContent
            data={eventVerification.data as EventTicketVerification | undefined}
          />
        )}
      </section>
    </main>
  )
}

export default CommercePaymentReturnPage
