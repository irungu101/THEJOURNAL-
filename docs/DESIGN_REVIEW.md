# Editorial redesign — design review

Date: 29 December 2026
Branch: `fix/editorial-redesign` (not merged)

This review is based on the frontend source, the shared CSS, and the seeded
local app. It lists evidence (page, component, file), not opinions.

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
