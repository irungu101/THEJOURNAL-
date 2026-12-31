# The Journal — Design Benchmark Spec

Single source of truth for the design benchmark restyle (`fix/design-benchmark`).
The five reference files in `docs/design-reference/` are reference only. They are
never imported into the app, and Tailwind is never added to the app.

The tailwind-config block is identical in all five reference files. The values
below were extracted from that block with a script.

## 1. Tokens

### Colour — light

| Token | Value | Our CSS variable |
| --- | --- | --- |
| primary | `#402044` | `--color-primary` |
| on-primary | `#FFFFFF` | `--color-on-primary` |
| primary-container | `#F3E5F5` | `--color-primary-container` |
| on-primary-container | `#2D0F32` | `--color-on-primary-container` |
| secondary | `#62408F` | `--color-secondary` |
| on-secondary | `#FFFFFF` | `--color-on-secondary` |
| secondary-container | `#EDDCFF` | `--color-secondary-container` |
| on-secondary-container | `#290055` | `--color-on-secondary-container` |
| tertiary (positive) | `#55642F` | `--color-tertiary` |
| on-tertiary | `#FFFFFF` | `--color-on-tertiary` |
| tertiary-container | `#D8EAA8` | `--color-tertiary-container` |
| on-tertiary-container | `#151F00` | `--color-on-tertiary-container` |
| error | `#BA1A1A` | `--color-error` |
| on-error | `#FFFFFF` | `--color-on-error` |
| error-container | `#FFDAD6` | `--color-error-container` |
| on-error-container | `#93000A` | `--color-on-error-container` |
| background | `#FAF7F2` | `--color-background` |
| on-background | `#1E1B1D` | `--color-on-background` |
| surface | `#FAF7F2` | `--color-surface` |
| surface-dim | `#E8E0DC` | `--color-surface-dim` |
| surface-bright | `#FFFDF9` | `--color-surface-bright` |
| surface-container-lowest | `#FFFDF9` | `--color-surface-lowest` |
| surface-container-low | `#F5F0EB` | `--color-surface-low` |
| surface-container | `#EFE8E4` | `--color-surface-container` |
| surface-container-high | `#E8E0DC` | `--color-surface-high` |
| surface-container-highest | `#DFD6D2` | `--color-surface-highest` |
| on-surface | `#1E1B1D` | `--color-on-surface` |
| surface-variant | `#ECDFE8` | `--color-surface-variant` |
| on-surface-variant | `#4D444C` | `--color-on-surface-variant` |
| outline | `#7E747C` | `--color-outline` |
| outline-variant | `#D4C9CE` | `--color-outline-variant` |
| inverse-surface | `#2D252C` | `--color-inverse-surface` |
| inverse-on-surface | `#FAF7F2` | `--color-inverse-on-surface` |
| inverse-primary | `#E5B8E6` | `--color-inverse-primary` |
| subtle blush | `#F4ECEF` | `--color-blush` |

### Colour — dark (`[data-theme='dark']`)

| Token | Value | Our CSS variable |
| --- | --- | --- |
| primary | `#E5B8E6` | `--color-primary` |
| on-primary | `#402044` | `--color-on-primary` |
| primary-container | `#5D3A60` | `--color-primary-container` |
| on-primary-container | `#FFEBFB` | `--color-on-primary-container` |
| secondary | `#D8B9FF` | `--color-secondary` |
| on-secondary | `#401C6B` | `--color-on-secondary` |
| secondary-container | `#573584` | `--color-secondary-container` |
| on-secondary-container | `#EDDCFF` | `--color-on-secondary-container` |
| tertiary | `#BCCE8E` | `--color-tertiary` |
| on-tertiary | `#283505` | `--color-on-tertiary` |
| tertiary-container | `#3E4C1A` | `--color-tertiary-container` |
| on-tertiary-container | `#D8EAA8` | `--color-on-tertiary-container` |
| error | `#FFB4AB` | `--color-error` |
| on-error | `#690005` | `--color-on-error` |
| error-container | `#93000A` | `--color-error-container` |
| on-error-container | `#FFDAD6` | `--color-on-error-container` |
| background | `#161215` | `--color-background` |
| on-background | `#EFE8EC` | `--color-on-background` |
| surface | `#161215` | `--color-surface` |
| surface-dim | `#120E11` | `--color-surface-dim` |
| surface-bright | `#383037` | `--color-surface-bright` |
| surface-container-lowest | `#100D10` | `--color-surface-lowest` |
| surface-container-low | `#1E191D` | `--color-surface-low` |
| surface-container | `#241F23` | `--color-surface-container` |
| surface-container-high | `#2E282D` | `--color-surface-high` |
| surface-container-highest | `#393238` | `--color-surface-highest` |
| on-surface | `#EFE8EC` | `--color-on-surface` |
| surface-variant | `#4D444C` | `--color-surface-variant` |
| on-surface-variant | `#D0C3CC` | `--color-on-surface-variant` |
| outline | `#998D96` | `--color-outline` |
| outline-variant | `#4D444C` | `--color-outline-variant` |
| inverse-surface | `#FAF7F2` | `--color-inverse-surface` |
| inverse-on-surface | `#1E1B1D` | `--color-inverse-on-surface` |
| inverse-primary | `#402044` | `--color-inverse-primary` |

## 2. Typography

Fonts: **Cormorant Garamond** (display and headlines; 400, 600, italic 400/600)
and **Lato** (UI and body; 400, 700). Loaded from Google Fonts with the existing
approach: `preconnect` to `fonts.googleapis.com` and `fonts.gstatic.com`, a
stylesheet `display=swap`, plus a preload of the two main CSS files. Fallbacks:
`Georgia, 'Times New Roman', serif` for display and `'Segoe UI', system-ui,
sans-serif` for body.

| Token | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `--text-display-xl` | 64/68 (mobile 32/36) | 600 | Homepage lead title |
| `--text-display-lg` | 48/54 (mobile 30/34) | 600 | Article title |
| `--text-headline-lg` | 36/42 (mobile 26/32) | 600 | Page H1 |
| `--text-headline-md` | 28/34 | 600 | Section H2 |
| `--text-headline-sm` | 22/28 | 600 | Row/card title |
| `--text-title-lg` | 20/28 | 700 (Lato) | Card title, buttons |
| `--text-title-md` | 16/24 | 700 (Lato) | UI labels |
| `--text-article-body` | 21/34 | 400 (Lato) | Article body |
| `--text-body-lg` | 18/28 | 400 (Lato) | Intro copy |
| `--text-body-md` | 15/24 | 400 (Lato) | Base body |
| `--text-body-sm` | 13/20 | 400 (Lato) | Meta |
| `--text-label-lg` | 14/20, 0.4px | 700 | Uppercase label |
| `--text-label-md` | 12/16, 0.6px | 700 | Uppercase label |
| `--text-label-sm` | 12/16, 0.8px | 500 | Eyebrow |

Headlines use Cormorant Garamond 600 with slightly negative tracking.

## 3. Spacing, radii, motion, layout

- Spacing: 4, 8, 16, 24, 32; section 72px desktop, 48px mobile; page margin 24px.
- Radii: 2px cards/panels, 4px default (buttons, inputs), 8px and 12px sparingly,
  full only for tiny chips and avatars. **No shadows** (menus use a hairline border).
- Motion: 150ms state change (`ease-out`), 250ms surface enter.
- Layout widths: 1320px app pages, 1120px home and article, 960px secondary,
  760px reading column. 12-column grid. 24px page margin; 16/24/32px container
  side padding by breakpoint.
- Separation: 1px hairlines; alternating `surface` and `surface-low` bands.

## 4. Component patterns

- Header: sticky 64px, bottom hairline, uppercase letter-spaced "THE JOURNAL"
  wordmark left, quiet centred text nav (active underlined), search / theme /
  notifications / account or "Sign in" right, membership button as solid plum.
- Ruled section: section padding, heading row, `border-bottom` hairline rows.
- Article row: small thumbnail, serif title, excerpt, meta, access label, ruled.
- Category block: serif category name, count, three latest titles as links.
- Membership card: plum-container panel, pass status, days left with thin
  progress bar, renew/join action.
- Stat card: 2px radius, hairline, large serif number, uppercase small label.
- Table: ruled rows, uppercase small headers, scrolls in its own wrapper,
  stacks to cards on phones.
- Thread message: 2px-radius bordered panel, initials avatar, username, role,
  time, reply quote, reactions.
- Side panel: bordered 2px-radius panel on `surface-container-low`.
- Form field: label above, input 4px radius, hint below, error below.
- Button: primary plum fill, white text, 4px radius; secondary outlined; text
  link underlined on hover; tertiary uppercase small label.
- Chip: uppercase small label, 2px radius; full radius only for tiny status dots
  and avatars.

## 5. Page mapping

| Reference | Our pages / routes | Template |
| --- | --- | --- |
| Homepage | `/` | `HomePage` (SiteLayout) |
| Article reading | `/articles/:slug` | `ArticleDetailPage` |
| Reader dashboard | `/account`, `/notifications`, `/choose-username`, login/register/forgot/reset/setup, `/membership`, `/membership/payment/return`, `/article-payment/return`, `/product-payment/return`, `/event-payment/return` | `ReaderAccountPage`, `NotificationsPage`, `ReaderAuthPage`, auth pages |
| Community salons | `/community` | `CommunityPage` |
| Creator studio | `/studio` and all `/studio/*` routes | `StudioLayout` shell + Studio pages |

Other public pages (`/articles`, `/events`, `/events/:slug`, `/products`,
`/products/:slug`, `/cart`, `/checkout`, `/orders/:orderId`, `/tickets/:ticketId`,
`/offers`, `/about`, `/contact`, legal pages, newsletter confirm/unsubscribe,
`/verify/:code`, 404) reuse the same primitives.

## 6. Decisions and deviations

Recorded as the work proceeds (see the final section).
