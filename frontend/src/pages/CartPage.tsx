import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowRight, Minus, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import { useCart } from '../features/cart/CartContext'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import Money from '../components/common/Money'
import './ShopPages.css'

function CartPage() {
  usePageMeta('Your cart — The Journal', 'Review your shop items before checkout.')
  const { items, subtotal, updateQuantity, removeItem, clearCart } = useCart()
  const { user } = useAuth()
  const { shopEnabled } = useSiteSettings()

  if (!shopEnabled) {
    return (
      <div className="shop-page">
        <div className="shop-empty">
          <h1>The shop is paused.</h1>
          <p>Check back soon. Your cart is saved on this device.</p>
          <Link className="button button-primary" to="/">
            Return home
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="shop-page">
      <header className="shop-page-header">
        <span className="eyebrow">Shop</span>
        <h1>Your cart</h1>
        <p>Your items are saved on this device.</p>
      </header>

      {items.length === 0 ? (
        <div className="shop-empty">
          <h2>Your cart is empty.</h2>
          <p>Browse the shop to find something to take home.</p>
          <Link className="button button-primary" to="/products">
            Visit the shop <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="cart-layout">
          <ul className="cart-list">
            {items.map((item) => (
              <li className="cart-row" key={`${item.productId}-${item.variantId ?? 'base'}`}>
                {item.imageUrl ? (
                  <img alt="" className="cart-row-image" src={item.imageUrl} />
                ) : (
                  <span className="cart-row-image cart-row-image-empty" aria-hidden="true" />
                )}
                <div className="cart-row-main">
                  <h2>
                    {item.slug ? (
                      <Link to={`/products/${encodeURIComponent(item.slug)}`}>
                        {item.name}
                      </Link>
                    ) : (
                      item.name
                    )}
                  </h2>
                  {item.variantName && <p className="cart-row-variant">{item.variantName}</p>}
                  <p className="cart-row-price">
                    <Money amount={item.price} /> each
                  </p>
                  {typeof item.stock === 'number' && item.stock > 0 && item.stock < 4 && (
                    <p className="cart-row-warning">Only {item.stock} left</p>
                  )}
                  {typeof item.stock === 'number' && item.stock <= 0 && (
                    <p className="cart-row-warning" role="alert">
                      Sold out. Remove this item to continue.
                    </p>
                  )}
                </div>
                <div className="cart-row-actions">
                  <div className="cart-qty" aria-label={`Quantity for ${item.name}`}>
                    <button
                      aria-label="Decrease quantity"
                      disabled={item.quantity <= 1}
                      onClick={() =>
                        updateQuantity(item.productId, item.variantId, item.quantity - 1)
                      }
                      type="button"
                    >
                      <Minus size={15} aria-hidden="true" />
                    </button>
                    <span>{item.quantity}</span>
                    <button
                      aria-label="Increase quantity"
                      disabled={
                        typeof item.stock === 'number'
                          ? item.quantity >= Math.min(20, item.stock)
                          : item.quantity >= 20
                      }
                      onClick={() =>
                        updateQuantity(item.productId, item.variantId, item.quantity + 1)
                      }
                      type="button"
                    >
                      <Plus size={15} aria-hidden="true" />
                    </button>
                  </div>
                  <strong className="cart-row-total">
                    <Money amount={item.price * item.quantity} />
                  </strong>
                  <button
                    aria-label={`Remove ${item.name}`}
                    className="cart-remove"
                    onClick={() => removeItem(item.productId, item.variantId)}
                    type="button"
                  >
                    <Trash2 size={16} aria-hidden="true" /> Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <aside className="cart-summary">
            <h2>Order summary</h2>
            <p className="cart-summary-line">
              <span>Subtotal</span>
              <strong>
                <Money amount={subtotal} />
              </strong>
            </p>
            <p className="cart-summary-note">
              Delivery, if available, is added at checkout.
            </p>
            {user ? (
              <Link className="button button-primary" to="/checkout">
                Checkout <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  className="button button-primary"
                  onClick={() => rememberLoginIntent('/cart', 'checkout')}
                  to="/login?next=%2Fcart"
                >
                  Log in to check out <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link
                  className="button button-outline"
                  onClick={() => rememberLoginIntent('/cart', 'checkout')}
                  to="/register?next=%2Fcart"
                >
                  Create an account
                </Link>
                <p className="cart-summary-note">
                  Your cart stays intact when you come back.
                </p>
              </>
            )}
            <button className="cart-clear" onClick={clearCart} type="button">
              Clear cart
            </button>
          </aside>
        </div>
      )}
    </div>
  )
}

export default CartPage