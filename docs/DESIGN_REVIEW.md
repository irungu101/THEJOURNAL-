# Editorial redesign — design review

Date: 29 December 2026
Branch: `fix/editorial-redesign` (not merged)

This review is based on the frontend source, the shared CSS, and the seeded
local app. It lists evidence (page, component, file), not opinions.

---

## Implementation status

Updated 29 December 2026. Branch `fix/editorial-redesign`.

| Item | Status | Evidence |
| --- | --- | --- |
| Design tokens | Done | `frontend/src/styles/editorial.css` (:root tokens, light and dark) |
| Shared Button, Card, Input | Done | `frontend/src/components/ui/Button.tsx`, `Card.tsx`, `Input.tsx`, `StudioForm.tsx` |
| Header | Done | `frontend/src/components/common/SiteHeader.tsx` (links, search, theme, account, member action) |
| Footer | Partly | `frontend/src/components/common/SiteFooter.tsx`; contact link added; some repeated links remain |
| Homepage sections | Partly | `frontend/src/pages/HomePage.tsx`; redesign exists, final section check pending |
| ArticleCard | Done | `frontend/src/components/common/ArticleCard.tsx` |
| Search | Done | `backend/apps/articles/views.py` (title, subtitle, tag, free-body ranking only) |
| Article page | Done | byline, TOC, share, related, previous/next, progress bar, code copy in article components |
| Bookmarks (model, endpoints, UI, IDOR tests) | Done | `backend/apps/articles/models.py`, `views.py`, saved stories UI, `backend/apps/core/test_redesign_contracts.py` |
| Contact endpoint | Done | `backend/apps/core/contact_views.py` (validation, honeypot, rate limit, optional Turnstile, one owner notice) |
| Contact public page | Done | `frontend/src/pages/ContactPage.tsx`, route `/contact`, footer and About links |
| Studio contact inbox | Done | `/api/v1/studio/messages/`, `frontend/src/pages/StudioMessagesPage.tsx`, nav unread badge |
| Homepage management in Studio | Missing | `SiteSettings.homepage_*` and `selected_work` fields exist only; no editor screen |
| Categories and tags organiser | Missing | models exist; no create/rename/reorder/delete/reassign or merge screen/endpoints |
| Article subtitle field | Done | `Article.subtitle` and editor support |
| SEO panel | Partly | `seo_title`, `seo_description` fields and API exist; collapsed editor panel and share image field not added |
| Site default SEO | Missing | no site-level SEO fields |
| Subscribers screen | Partly | CSV export exists in Studio newsletter; search/status/remove list not built |
| Reading insights counting and card | Done | daily counter plus cookie dedupe, `/api/v1/studio/insights/`, Studio Reading card, views in articles list |
| About page | Done | `frontend/src/pages/AboutPage.tsx`, contact link added |
| Legal page layout | Partly | legal pages exist; 680px readable column/content list not verified |
| Event date/time rules and pickers | Done | `Event.multi_day`, server `clean()`, `DateTimePicker`, `nairobiTime.ts` |
| Paywall box | Done | `frontend/src/features/articles/components/ArticleAccessPanel.tsx` |
| Public events pages | Done | `EventDetailPage.tsx` two-column layout and states; `EventsPage.tsx` date cards, filters, past collapse |
| Studio event form | Done | sections, Nairobi pickers, duration presets, multi-day switch, warnings, live summary, publish bar last |
| Studio event dashboard | Partly | cards, public page, attendees/check-in/export, scanner link and share link exist; sold/revenue progress bars and resend-ticket action not built |
| Ticket and pass codes and scanning | Done | `backend/apps/core/codes.py`, `verification_resolve.py`, short codes/backfill, Verify/Scan pages, pass actions |
| Public contact page tests, backend tests | Done | `ContactPage.test.tsx`, `test_contact_inbox.py` |
| Playwright browser crawl and screenshots | Missing | not run in this session |
| Bundle and security checks | Partly | build, manage.py check, makemigrations --check run; crawl/audit tools not run |

---

## 1. Evaluation

### What feels generic, cluttered or inconsistent

**Visitor view**

- The home page stacks repeated calls to action: the hero has two buttons, then
  a featured section with "All articles", a membership marketing band, a
  community teaser band, a "Meet the writer" band, and an event teaser.
  Evidence: `frontend/src/pages/HomePage.tsx` (sections `landing-membership`,
  `landing-community`, `lp-writer`, `landing-events`).
- The hero has decorative layers that do not carry information: an arch shape,
  ground shadow, radial glow and gradient band. Evidence:
  `frontend/src/pages/LandingHero.css` (`.lp-hero` linear-gradient, `.lp-arch`
  gradient, `.lp-stage::before` radial-gradient, `.lp-ground-shadow`).
- Promotional proof-point rows, badges, sparkle icons and marquee-style strips
  have been removed before, but their CSS classes remain as dead weight
  (`lp-proof`, `lp-marquee`, `lp-badge`, `lp-sparkle` hooks in tests). Evidence:
  `frontend/src/pages/HomePage.test.tsx` and `App.css`.
- The header has six primary links (Home, Articles, Events, Shop, Community,
  Membership) plus a separate secondary set (About, Offers) reachable only in
  the mobile menu, plus a search toggle, theme toggle, notification bell, cart
  and account menu. Membership is both a top-level link and a primary button.
  Evidence: `frontend/src/components/common/SiteHeader.tsx`.
- The footer repeats Events and Shop in two columns, repeats About and Offers in
  the bottom legal row, and hard-codes an email address and copy instead of
  reading settings. Evidence: `frontend/src/components/common/SiteFooter.tsx`.
- Article cards show a duplicate price: an access pill over the image and a USD
  estimate line in the meta row. Evidence:
  `frontend/src/components/common/ArticleCard.tsx`.
- The articles page adds a featured slot on top of the uniform grid, so one
  article can appear twice in a filtered list. Evidence:
  `frontend/src/pages/ArticlesPage.tsx` (`featuredStory` removed from
  `remainingArticles`).

**Creator view (Studio)**

- Studio pages are dense but consistent with the old theme. They inherit
  rounded (pill) controls, purple gradients and drop shadows from `App.css`.
  Evidence: `frontend/src/components/ui/StudioForm.css`,
  `frontend/src/layouts/StudioLayout.css`.
- There is no home-page curation screen, no reading statistics, no subscriber
  list (only CSV export), and no contact inbox. Evidence:
  `frontend/src/layouts/StudioLayout.tsx` navigation and
  `backend/apps/studio/urls.py`.

### Measured inconsistencies in CSS

Measured with a script over all 38 CSS files under `frontend/src` (source files,
not the built bundle), before this redesign:

| Property | Distinct raw values found | Should collapse to |
| --- | --- | --- |
| `font-size` declarations | 132 | 5 tokens: 14px small, 18px body, 19px article, plus the heading scale (H1 clamp, H2 28px, H3 21px) |
| `border-radius` values | 47 (from `0.35rem` to `999px` and multi-corner values) | 3 tokens: 6px card/input, 4px button, full radius for small chips only |
| `box-shadow` values | 52 | 2 tokens: menu, dialog |
| Hex colours | 106 | 1 palette per theme (paper, ink, muted, accent, hairline, 3 status colours) |

Additional evidence: `frontend/src/App.css` is 4,787 lines and
`frontend/src/AppAdditions.css` is 321 lines, with overlapping page styles
(`frontend/src/pages/AppAdditions.css`, `frontend/src/components/ui/Layout.css`).

---

## 2. Remove list

- Home page membership marketing band, community teaser band, event teaser,
  proof-point rows, marquee, badges (only the sections listed in Part 4 stay).
- Decorative gradients, glows, mesh, grain, blurred shapes and outlines (hero
  gradient, arch, ground shadow, stage glow). Functional image overlays stay.
- Pill-shaped buttons and pill-shaped theme/search toggles.
- Duplicate price display on cards (one access label only).
- Decorative icons inside headings, cards and proof rows (icons remain only
  for navigation, status and actions).
- The extra "featured" slot at the top of the articles list.
- `Offers` and `Membership` as top-level header links (Membership moves into
  the account menu and footer for members).
- Repeated footer columns and duplicate links.
- Dead hero CSS (`LandingHero.css` replaced by the editorial layout).

## 3. Retain list

- All routes and APIs, paywall and entitlement rules, payment verification,
  `/membership/payment/return`, the webhook, Google auth, `/health`, and the
  RLS lockdown migration.
- Serif display headings (Playfair Display) and sans UI text (DM Sans).
- Plum/purple as the one accent colour.
- Light and dark themes, saved in the existing theme provider.
- Every Studio feature and its grouped navigation.
- Existing comments/discussion controls on articles.
- Newsletter double opt-in endpoints.
- Partial-cutout photos `/images/owner-home-cutout.webp` and
  `/images/owner-studio-cutout.webp` with the `.jpg` fallbacks.
- Existing tests that cover behaviour (payments, access, permissions).

## 4. Redesign list

- Design tokens and shared primitives (`frontend/src/styles/editorial.css`,
  `frontend/src/components/ui/Button.tsx`, `Card.tsx`, `Input.tsx`).
- Header (64px, five links, one primary action) and footer (three short
  columns).
- Home page (intro, featured, latest, categories, selected work, newsletter,
  about) with 72px section spacing (48px on mobile).
- Articles list (one uniform card, search with highlights, access label),
  article reading column (680px), table of contents, end-of-article actions,
  bookmarks, paywall panel styling.
- Secondary pages inherit the tokens; legal pages get the reading column and a
  table of contents.
- Studio: home-page curation, reading insights, subscribers list, contact
  messages inbox, categories/tags organise screen (see Part 7 notes below).

## 5. Missing useful features

- Bookmarks ("Saved" list) for readers.
- Home-page curation (featured choice, intro text, selected work).
- Private reading statistics for the owner.
- Subscriber list with search and remove (export already exists).
- Public contact page and Studio inbox.
- Default SEO settings for the site.
- (Deferred, not built now) media library, donations, booking, downloadable
  resources, paid sponsorships.

## 6. Proposed site structure

**Public map**

```
/                     Home
/articles             Articles list (search, category, sort)
/articles/:slug       Article + contents + end-of-article actions
/events, /events/:slug          when events are enabled
/products, /products/:slug      when the shop is enabled
/cart, /offers                  when the shop is enabled
/community            Community (signed-in readers)
/about                About the creator
/contact              Contact the creator (new)
/membership           Membership plans
/newsletter/*         Confirm / unsubscribe
/login, /register, /forgot-password, /reset-password, /setup-account
/account              Account (Library / Saved, Pass, Orders, Rewards, Settings)
/terms-of-service, /privacy-policy, /refund-policy, /community-guidelines
```

All existing routes stay. `/products` and `/events` redirect to `/articles`
or show the existing disabled state when their flags are off (no route is
deleted).

**Studio map**

```
/studio                      Overview (+ Reading card)
/studio/articles             Articles list (search, filters, views, actions)
/studio/articles/new|:id/edit
/studio/organise             Categories and tags (new)
/studio/site/homepage        Home page curation (new)
/studio/audience/subscribers Subscribers list (new)
/studio/audience/messages    Contact messages inbox (new)
/studio/settings             Site settings, default SEO, homepage intro
/studio/newsletter           Newsletter drafts (existing)
/studio/community, /readers, /memberships, /rewards, /finance, /transactions,
/studio/events, /studio/shop/*, /studio/products, /studio/security, /studio/team
```

## 7. Design system summary (tokens in Part 2)

Defined in `frontend/src/styles/editorial.css` and documented at the top of
that file.

- **Colour (light):** paper `#f7f3ec`, raised `#fffdf9`, soft `#efe9de`, ink
  `#211d24`, ink-soft `#423c47`, muted `#5f5865`, accent `#6b3f96`, accent
  hover `#56307e`, accent soft `#ece2f4`, hairline `#ddd5c8`, danger
  `#8a2a33`, success `#1f5c39`.
- **Colour (dark):** paper `#151217`, raised `#1e1a23`, soft `#26212d`, ink
  `#ece7ee`, ink-soft `#cdc5d3`, muted `#a79faf`, accent `#c1a3e6`, hairline
  `#3a3341`, danger `#f09aa2`, success `#8fd6a8`.
- **Type:** `--text-small: 14px`, `--text-body: 18px`,
  `--text-article: 19px` with 1.7 line-height, H1
  `clamp(30px, 4vw, 44px)` (28px in account and Studio), H2 28px, H3 21px.
  Article measure: 680px (about 66 characters). Letter-spacing tightens only
  on large headings.
- **Spacing:** 4, 8, 12, 16, 24, 32, 48, 72. Container 1120px, measure 680px.
- **Shape:** card/input radius 6px, button radius 4px, chips full radius,
  1px hairline borders, shadows only on menus and dialogs.
- **Buttons:** primary solid, secondary outline, text link (`Button.tsx`).
- **Motion:** colour and opacity only, 150ms; `prefers-reduced-motion` is
  honoured in `index.css`.
- **Icons:** only for navigation affordances, status and actions.

Contrast is checked in `frontend/src/styles/editorial.test.ts` for both themes
(ink, ink-soft, muted, accent, accent-contrast, danger, success on paper and
raised surfaces).

## 8. Prioritised implementation plan and feature evaluation

Plan order (as requested): 1 review, 2 tokens and primitives, 3 header/footer
and page templates, 4 home page, 5 articles/search/reading/bookmarks, 6
secondary pages, 7 Studio additions, 8 feature verdicts, 9 sweep.

Deferred items in Part 7 (not built in this pass, listed honestly in the final
report): the Studio "Organise" screen for categories/tags, the Studio home
page curation UI and the Studio reading-insights UI if not completed; their
APIs are the first follow-up. The Media page is optional and deferred to the
future list.

### Feature evaluation table

| Feature | Verdict | Reasoning | Effort |
| --- | --- | --- | --- |
| Newsletter subscriptions | Exists, keep | Double opt-in already works and is tested. | None |
| Paid articles | Exists, keep | Paywall, entitlements and reconciliation must not change. | None |
| Reader bookmarks | Build now | Readers need a simple way to return to stories. Additive model and endpoints; "Saved" list in Account > Library. | Small |
| Personal media kit | Future | A static Studio-managed page. Low value until there is press interest. | Small |
| Donations or voluntary support | Future | Reuse the Paystack pipeline later with a reader-chosen amount. Needs careful payment work, so not now. | Medium |
| Consultation booking | Future | Start with a settings link to an external booking page and a "Work with me" button, not a booking system. | Small |
| Downloadable resources and library | Future | Needs private file storage, which the single free service does not have. | Medium |
| Digital product store | Not now | The shop sells physical merchandise; paid articles already cover digital reading. | Large |
| Creator portfolio | Light version now | "Selected work" items on the home page, managed in Studio (max 6, hidden when empty). | Small |
| Sponsored content management | Future | Add a "Sponsored" label flag on articles when sponsorship exists. | Small |


---

## Final redesign notes (29 December 2026)

### Event date rules as built

- All event times are Africa/Nairobi (UTC+3), converted to UTC for storage.
- Start must be in the future (today only if later than now); editing cannot move a start into the past.
- The end is always stored explicitly. Default duration is 2 hours; presets are 1 hour, 2 hours, 3 hours, half day (4 hours), all day (until 23:59 the same day), and Custom.
- Minimum duration is 15 minutes. Maximum is 24 hours unless `multi_day` is on, which raises the limit to 14 days.
- Changing the start keeps the duration and shifts the end.
- Sales controls stay disabled until a valid start exists. Sales open defaults to now or a chosen future time before close. Sales close presets are event end, event start, 1 hour before, 2 hours before, 1 day before, or a custom time after open and not after the event end. Presets recalculate when the event changes unless custom.
- Soft warnings (never block saving): start between 00:00 and 05:00, end after midnight on another day, duration over 12 hours, start more than 12 months away.
- The reusable `DateTimePicker` uses React and CSS only: month grid, 5-minute time steps in 24-hour clock, "Nairobi time", past dates/times disabled, minimum end time start + 15 minutes, arrow keys move days, Cancel/OK footer, nothing written until OK, Escape/Cancel/outside discards, focus moves to the next field after OK, and it becomes a bottom sheet on phones.

### Code and scan model

- Every ticket, order pass and receipt has a long token (used in the `/verify/<token>` QR URL) and a 10-character short code from `ABCDEFGHJKMNPQRSTVWXYZ23456789`, shown grouped as `XXXXX-XXXXX`.
- `apps/core/verification_resolve.py` is the single resolver used by public `/verify`, Studio Scan and manual lookup. It normalises case, spaces, dashes, zero-width characters, URL encoding, query strings, trailing slashes and lookalike characters (O to 0, I/L to 1), accepts full verify URLs, tokens, short codes, order numbers and ticket numbers, and answers payment references with a helpful message.
- Outcomes have distinct HTTP statuses and UI messages: valid, already used at time by who (409), check-in window early/late (409), cancelled event or ticket (410), unpaid order (409), unknown code (404), sign-in needed (401), 2FA needed (`mfa_required`), rate limited (429), and server error with Retry.
- Check-in opens 12 hours before the start and closes 2 hours after the event ends; orders have no time window. Check-in is atomic and one-time.
- Repair tools: management command `repair_verification_codes` and owner-only Studio > Payments > Repair codes.

### Feature verdicts

| Feature | Verdict | Reasoning and effort |
| --- | --- | --- |
| Newsletter subscriptions | Keep | Double opt-in, unsubscribe and CSV export already exist. |
| Paid articles | Keep | Core entitlement and Paystack flow; paywall redesigned only. |
| Reader bookmarks | Built now | Model, endpoints, saved-stories UI and IDOR tests exist. |
| Personal media kit | Future | Small static page later; not needed for launch. |
| Donations or voluntary support | Future | Reuse the Paystack pipeline later; adds payment complexity now. |
| Consultation booking | Future | Start with an external booking link and "Work with me" button later. |
| Downloadable resources library | Future | Needs private file storage and signed access. |
| Digital product store | Not now | Shop already sells physical products; digital delivery adds tax and refund scope. |
| Creator portfolio (light) | Built now | Selected work items stored in `SiteSettings.selected_work` and shown on the homepage when present; editor screen still to add. |
| Sponsored content management | Future | Add a simple "Sponsored" flag later; no workflow now. |

### What remains deferred

- Studio homepage editor (featured article, intro copy, categories, selected work).
- Studio categories/tags organiser and tag merge.
- Studio subscriber list with search, status filter and removal (export exists).
- Collapsed article SEO panel with share image and site-level default SEO.
- Studio event dashboard revenue/sold progress bars and resend-ticket action.
- Playwright crawl, screenshots and browser journey re-run in a real Edge browser.
- Optional Part 13 merge into `main` was not done.
