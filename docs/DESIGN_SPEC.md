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

- The legacy `/` masthead (headline, paragraph, creator cutout and two actions) stays at the top of the homepage as a compact band, because the existing homepage tests and the owner's hero require it. The benchmark lead-essay layout (6-column lead plus a ruled secondary column) follows directly below it.
- Secondary stories in the homepage lead column show reading time, not category, so a hidden category never appears in the DOM (keeps the homepage category-visibility test true).
- The footer keeps the existing three columns (brand, Read, The site) because the existing footer test and the ShopToggle test pin those exact links. A Studio link stays in the header for managers instead of a fourth footer column.
- The header "Log in" link is now "Sign in" (quiet text link). Tests that matched `/log in/i` were updated; no behaviour changed.
- The Articles page H1 is "Articles" (was "The writing"); its eyebrow is restyled to the uppercase label.
- The Reader account keeps its 240px left sidebar (the existing layout test pins it) and the bottom bar on phones rather than converting the desktop sidebar into a horizontal tab row. Tokens, borders, radii and type are restyled.
- The Community keeps its existing single bordered chat panel with the composer, channel switcher, highlights, reactions and moderation menus in place. It is restyled to the 2px-radius, hairline, Lato and Cormorant system. The reference three-column grid is not built because it would need new layout markup and behaviour that does not exist in our product.
- The Studio keeps its grouped navigation, badges and routes. The light-mode photo watermark is removed and the Studio background is plain ivory with the 256px ruled sidebar; dark mode uses the plain dark surface for the same readable ruled look. Cards, panels and tables are restyled through tokens; the shared `.pr-table--stack` primitive stacks tables to cards on phones, while existing Studio tables keep their own scroll wrapper.
- Event, shop, ticket, pass, QR, membership, legal, contact, about and confirmation pages inherit the shared tokens, 2px panels, hairlines, fonts and focus styles through `benchmark.css`. Their existing markup and flows are unchanged; a full per-page JSX rewrite to the primitive components was not done.
- No Tailwind, CDN, new dependency, stock image, fake content or new route was added. All images come from our API or `/images/`.
- Reference screenshots were rendered locally into the gitignored `e2e/reference/` folder (5 HTML files at 1440 and 390 px in Edge).
- Browser check (Edge, seeded local server): `/`, `/articles`, `/login`, `/events`, `/membership` at 1440 and 390 px, light and dark, all return 200 with zero horizontal overflow, Cormorant Garamond loaded, and body backgrounds `#FAF7F2` (light) and `#161215` (dark). Anonymous session checks log expected 401 console messages.

## Implementation status (design benchmark pass)

Completed and pushed on `fix/design-benchmark`:
- Tokens, fonts (Cormorant Garamond, Lato), primitives, public header/footer and homepage (earlier session).
- Part A: homepage hero removed; section order is lead essay, recent essays, categories, creator/membership card, newsletter, selected work, footer.
- Part B: reader account desk: eyebrow, serif greeting, horizontal underlined tab row (all existing tabs retained), 12-column grid (main span 8: saved library, orders/tickets; aside span 4: membership card, rewards), ruled transactions table below, bottom bar on phones.
- Part C: community salon: 12-column layout in the 1320px container: left rail with "Community" H1 and ruled channel list, centre thread panel with composer and mentions, right panel with highlighted messages and house rules; media queries stack it on tablet and phone.
- Part D (partial): Studio keeps its 256px grouped sidebar and every route; dashboard stat grid is 4 columns with bordered cards and a sticky table header style.
- Part E (partial): paywall heading "Finish this essay with a membership" and "Continue the conversation" heading; all access rules, prices and login-intent links unchanged.

Deliberate deviations:
- Studio overview keeps the existing photo banner (owner studio photo) instead of a plain text header row; the reference pipeline table (recent articles) is not added to the dashboard because the overview query does not return article rows.
- Community right panel has highlighted messages (when pinned exist) and house rules; the members list is not shown; Inbox and Manage stay in the chat header instead of the right panel. Message bubbles keep the bordered 2px panel look but existing avatars/reaction pills remain.
- Studio dashboard hero and article side rail (contents/share/save) are not rebuilt to the reference yet.

Not done in this pass:
- Part F: remaining pages (events, shop, tickets, membership, about, contact, legal, payment return, search, 404) still rely on the override layer.
- Part G: `frontend/src/styles/benchmark.css` and old page stylesheets are not deleted yet.
- Part H: full nine-width layout audit and token contrast table not run; only spot checks at 1440/390 in light and dark (public pages, article, reader account, studio overview, studio articles, community) were run in Edge with zero horizontal overflow.
- Part I: full route/nav diff, Playwright crawl, journeys and security scans not run in this pass. Full backend tests ran: 849 tests, OK (3 skipped).

## Design foundation fix (alignment, modern editorial type, shared shell)

The earlier "creative direction" tokens (Playfair Display, Inter, paper #F6F3ED,
plum #482447) were replaced. The reference tokens and fonts from section 1-2 of
this spec are live again: Cormorant Garamond 600 headlines, Lato body, primary
`#402044`, background `#FAF7F2`, surface-low `#F5F0EB`, secondary `#62408F`.

- One public container: `--container-public: 1200px`, centred, with 16px side
  padding below 640px, 24px from 640px, 32px from 1024px. Header, every home
  section and the footer share the same `ed-container` class and the same
  content edge. Reading column stays 760px. App container stays 1320px for the
  reader area, community and Studio.
- `frontend/src/styles/foundation-fix.css` is loaded last (after
  `benchmark.css`) and holds the shared container, type, case, spacing, image,
  footer and responsive rules. Per-section max-widths and stray side margins
  are overridden at the root.
- Sentence case everywhere except tiny eyebrow labels (12px, Lato 700,
  0.08em tracking). The wordmark keeps spaced uppercase with 0.12em tracking at
  15px, the same height as the nav text. Nav and buttons are Lato 15px, weight
  500-600, no tracking; primary button keeps the plum fill, white text, 4px
  radius and 44px height.
- Access labels moved out of the image into the meta row under the title, so
  they are never clipped. Lead image is 3:2 capped at 520px; cards are 16:10.
- Footer is a 12-column grid inside the shared container (brand 4 columns,
  three link columns Read / The site / Legal), compact 10px link gaps, and one
  hairline above a bottom row with the copyright and inline legal links.
- Copy changes are listed in `docs/COPY_TO_APPROVE.md`.
- `e2e/tests/alignment.spec.ts` with helper `e2e/helpers/alignment.ts` checks
  the shared edge at 1440, 1280, 1024, 768, 390 and 375 px for home, articles,
  events, shop, membership, about and contact, and checks the centred reading
  column on an article.

Before / after (1440px, homepage): the brief measured header/footer at x=166,
lead section at x=291 and category/creator blocks at x=423. After the fix the
header logo, all five home section containers and the footer inner all have
content edges at x=152 (right edge 1288) at 1440px, and x=16 (right edge 374)
at 390px. Playwright alignment spec: 7/7 pass across all six widths.

Deliberate deviations and open items:
- Reader area, community and Studio keep their 1320px app container and only
  inherit the type, case and surface rules. Their full structural rebuild is a
  later task.
- Events, shop, membership, about, contact and legal pages inherit the shared
  container and type rules; their own markup and flows are unchanged.
- Full nine-width layout audit across every route and role was not completed
  in this pass; see the final report.

Preview:
```
cd backend
E2E_DB_PATH=C:/Users/irung/creator-platform/backend/preview.sqlite3 DJANGO_SETTINGS_MODULE=config.e2e_settings E2E_FRONTEND_URL=http://127.0.0.1:8000 python manage.py runserver 127.0.0.1:8000 --noreload --insecure --nothreading
```

## Photo-editorial redesign v2 (fix/photo-editorial)

This section replaces the earlier token and type decisions for the public site.
Reference images are in `docs/design-reference/v2/`.

### Tokens

Light: background `#FBF9F5`, surface `#FFFFFF`, low surface `#F5F1EA`, hairline
`#E7E1D7`, ink `#1F1B1E`, muted ink `#5F5860`, plum `#402044`, plum hover
`#2D1530`, plum band `#4A2146`. Semantic colours only for status.
Dark: background `#151215`, surface `#1E1A1D`, hairline `#2E282C`, text
`#F4EFEA`, muted `#B9AFB5`, accent `#E5B8E6`. The theme toggle is unchanged.

No shadows. No gradients except the soft dark overlay behind text on photos.

Contrast (computed): light ink/bg 16.19, muted/bg 6.54, plum/bg 13.24,
white/plum 13.93, white/plum band 13.15, band text 10.45; dark text/bg 16.28,
muted/bg 8.73, accent/bg 10.92, text/surface 15.06.

### Fonts

Google Fonts with `display=swap`, preconnect and preload of the Newsreader and
Inter stylesheets: Bodoni Moda 400 (wordmark only, fallback Playfair Display,
Georgia, serif), Newsreader opsz 6..72 weights 300/400/500 and italic 300/400
(headlines, decks, pull quotes, article body), Inter 400/500/600 (interface and
short excerpts). CSP already allows `fonts.googleapis.com` (style-src) and
`fonts.gstatic.com` (font-src), so no backend change was needed.

### Type scale and layout

H1 `clamp(40px, 5vw, 64px)` light serif; section H2 `clamp(28px, 3vw, 36px)`;
card title 22 to 26px; deck italic 20 to 24px; article body Newsreader 400
20px/1.7 in a 700px column; UI and excerpts Inter 15 to 16px; small labels 12px
sentence case in plum. 2px radius on panels and inputs, 4px on 44px buttons,
plum fill with white text, secondary outline. One 1200px Container for header,
sections and footer; 700px reading column; 72px section spacing (48px mobile).

### What was built

- `components/common/Photo.tsx`: fixed ratios (cover 4:3, card 3:2, portrait and
  thumbnail 4:5, hero 16:9), object-fit cover at 50% 30%, explicit width and
  height, async decoding, lazy by default and eager + fetchpriority high for the
  one above-the-fold image, stone tile while loading, flat serif fallback tile
  on error, caption and credit in grey small text, overlay mode with a dark
  gradient only behind the text.
- `styles/photo-editorial.css` (loaded last in `main.tsx`): the whole v2 public
  site layer. Tokens were updated in `styles/editorial.css`; `styles/theme.css`
  keeps legacy aliases only.
- Masthead (`SiteHeader`): slim utility row (Nairobi date, Search, account or
  Sign in, plum Become a member / My pass), centred Bodoni Moda wordmark with
  italic tagline, hairline, centred nav (Stories = Articles route, up to four
  top categories with published articles from the API, divider, Events and Shop
  only when enabled, Community, About). On scroll the masthead collapses to a
  56px sticky bar (compact wordmark, nav, search, account); a compensating
  margin on `.page-main` keeps the layout shift at zero. Mobile has the compact
  bar (menu, wordmark, search link), a horizontally scrolling link strip and a
  full-height menu. Announcement banner restyled as a slim ink bar.
- Footer: wordmark with italic tagline, columns Read / The magazine / Small
  print, copyright and legal row.
- Home: cover essay (photo 7 cols + text 5 cols), This week strip, up to three
  category sections (asymmetric two-up, three-up when three or more), pull quote
  only from a public quote block of a free lead essay (fetched from the detail
  API and checked for `access_type === 'FREE'` and full content access),
  feature row with Ideas and reflections, plum membership band with the real
  cheapest active plan (KES main figure, small USD estimate, hidden for active
  members), About strip, newsletter, selected work when present. The old hero,
  creator box and hover lift were removed.
- Stories (`ArticlesPage`): full-bleed 16:9 hero capped at 70dvh with title,
  deck and Read link over the gradient, rail of the latest eight dated 4:5
  thumbnails with scroll snap and arrow buttons, text category tabs, three
  column photo grid (2 then 1 column), Load more, skeletons, empty and error
  states. Search, category, access and sort params unchanged.
- Article: category label, large serif title, italic deck, byline row with
  Share and Save for later, full-container 16:9 hero with caption and credit,
  700px Newsreader 20px/1.7 reading column, sticky contents on wide screens
  (collapsible details below 1280px) only for long articles, restyled paywall
  panel (unchanged access rules, prices and flows), author box, conversation,
  three related Photo cards, previous/next, newsletter block. Reading progress
  bar kept.
- Membership: split hero (text left, portrait Photo right from a featured
  article cover with a real photograph, otherwise the owner cutout on a stone
  tile; `/images/membership-reader.jpg` is not in the repository), real plans as
  bordered panels with Money (KES main figure + small USD), What you get from
  real plan benefits, gift-code box, status for current members. All login
  intent and payment logic unchanged.
- Events and shop list pages: Photo-led cards (event 3:2, product 4:5) with
  date label, status, venue, price and sold-out badge; detail pages keep their
  behaviour and inherit the tokens. About uses `owner-studio.jpg` beside the
  creator bio (fallback `owner-home.jpg`). Contact, legal pages and auth
  (centred 440px bordered panel under the wordmark) use the same system.

### Route and nav labels

All routes unchanged. Visible labels changed: "Articles" -> "Stories" in the
main nav and footer; footer columns "The site" -> "The magazine", "Legal" ->
"Small print".

### Deliberate deviations and skipped items

- Reader area, community and Studio: `styles/connected-editorial.css` (loaded
  last) applies the v2 palette, Newsreader headings, flat hairline panels with
  2px radius, 4px plum buttons, sentence-case labels and the 44px targets. The
  existing structural layers (`benchmark.css`, `foundation-fix.css`) hold the
  12-column reader desk with a horizontal tab row, the community rail / thread /
  panel columns, the 256px ruled Studio sidebar with grouped navigation, stat
  cards and ruled tables that become stacked cards on phones (<=639px), so they
  are still used and were not removed.
- The homepage cover excerpt is generated from real fields (title, author,
  category) because the list API does not return a separate excerpt field.
- The membership hero photo uses a featured article cover or the owner cutout
  because `/images/membership-reader.jpg` is not present.
- The Nowness-style dark top bar is the existing announcement banner (shown
  only when an announcement is active), not a new permanent bar.
- E2E alignment spec: 7/7 pass across six widths (1440, 1280, 1024, 768, 390,
  375).
- Layout audit (`e2e/tests/layout-audit.spec.ts`, 166 route visits, 9 widths,
  light and dark): page-overflow 0, beyond-viewport 0, clipped-text 0,
  header-overlap 0, fixed-overlap 0, touch-target budget violations 0 (after
  fixing week, feature-aside and footer links to 44px and hiding Studio table
  headers on phones without clipped text). Small-text findings (12 to 13px
  labels and meta, 16k rows) and touch-inline findings (104 inline prose links)
  remain outside the budget by design of the audit.
- `e2e/tests/crawl.spec.ts` journeys test (mobile menu, empty form validation, paid article gate, pass/ticket layout): pass on the threaded local server. Screenshots in `e2e/screenshots/pe-*.png`.
- Tests: frontend 437 tests / 87 files before, 471 tests / 92 files after (all pass). Updated tests that
  pinned old visuals: editorial tokens, foundation wording, footer columns,
  header label, fonts, article card hover, homepage section ids/order.
