import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('The page crashed:', error.message, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="boundary-screen" role="alert">
          <span className="eyebrow">Something went wrong</span>
          <h1>We hit a small bump.</h1>
          <p>
            This page could not be displayed. Reload to try again, or return to
            the homepage.
          </p>
          <div className="boundary-actions">
            <button
              className="button button-primary"
              onClick={() => window.location.reload()}
              type="button"
            >
              Reload page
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
