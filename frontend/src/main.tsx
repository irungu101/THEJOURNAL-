import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import './styles/theme.css'
import './components/ui/StudioForm.css'
import App from './App.tsx'
import './styles/editorial.css'
import './styles/layout-foundation.css'
import './styles/benchmark.css'
import './styles/foundation-fix.css'
import './styles/photo-editorial.css'
import './styles/connected-editorial.css'
import { CartProvider } from './features/cart/CartContext'
import { ThemeProvider } from './features/theme/ThemeContext'
import { queryClient } from './lib/queryClient'
import { installClientErrorReporting } from './lib/clientErrorReporter'

installClientErrorReporting()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <CartProvider>
          <App />
        </CartProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
)