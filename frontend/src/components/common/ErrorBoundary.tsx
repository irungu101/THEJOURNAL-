import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

function screenLabel() {
  if (typeof window === 'undefined') return 'this screen'
  const path = window.location.pathname
  if (path.startsWith('/studio/finance')) return 'Finances screen'
  if (path.startsWith('/studio/transactions')) return 'Payments screen'
  if (path.startsWith('/studio')) return 'Studio screen'
  if (path.startsWith('/community')) return 'Community screen'
  if (path.startsWith('/account')) return 'Account screen'
  if (path.startsWith('/articles')) return 'Articles screen'
  if (path.startsWith('/events')) return 'Events screen'
  if (path.startsWith('/products') || path.startsWith('/cart') || path.startsWith('/checkout')) {
    return 'Shop screen'
  }
  return 'this screen'
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen error:', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="boundary-screen" role="alert">
          <span className="eyebrow">Something went wrong</span>
          <h1>We could not show the {screenLabel()}.</h1>
          <p>
            Something went wrong on this screen. You can try again, or return to the
            homepage.
          </p>
          <div className="boundary-actions">
            <button
              className="button button-primary"
              onClick={() => this.setState({ hasError: false })}
              type="button"
            >
              Try again
            </button>
            <a className="button button-outline" href="/">
              Return home
            </a>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}

export default ErrorBoundary
