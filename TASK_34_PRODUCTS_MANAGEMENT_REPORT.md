# TASK 34 — PRODUCTS AND MERCHANDISE MANAGEMENT REPORT

Date: 2026-12-16
Scope: Single-publication product and merchandise management in Studio, public published-product display, tests and verification.

---

## 1. Initial findings

- No existing Product model, product API, or product management page existed. Existing product references were limited to:
  - `Transaction.Kind.PRODUCT` in `apps.memberships` (not a product catalogue).
  - `Promotion.PromotionType.MERCHANDISE` in `apps.promotions` (promotion content, not product records).
  - Studio "Products" sidebar item pointing to the `StudioSectionPage section="coming-soon"` placeholder at `/studio/products`.
- Existing patterns reviewed and reused: `apps.events` models/serializers/views/tests (status transitions, `published_at`, validation, public/Studio API split), `IsPublicationManager` authorization, DRF pagination, `apps.studio` URL namespace, frontend Studio page/form/CSS conventions, `apiClient` CSRF helpers, React Query patterns, editorial photo library, and Vitest/Testing Library patterns.
- Backend live settings connect to remote Supabase PostgreSQL with live data. Live database was treated as read-only. All backend tests ran with `config.test_settings` (isolated SQLite). Migration `products.0001_initial` was created but NOT applied to Supabase.
- Existing running local servers were used for inspection; no second server was started.

## 2. Existing functionality reused

- `IsPublicationManager` from `apps.accounts.permissions` for all Studio product endpoints.
- Existing 403/404/400 API behaviour and CSRF-enforced writes in tests.
- Existing `config/urls.py` API prefix, `apps.studio/urls.py` namespace, and `config/settings.py` app registration.
- Existing frontend `getJson`, `postJson`, `patchJson`, `ApiError`; query client; Studio layouts, design classes and CSS variables; `editorialPhotos` cover image library; public SiteHeader navigation.
- Existing article-style publication status model (`DRAFT` / `PUBLISHED` / `ARCHIVED`) and server-controlled `published_at` timestamp.
- No existing event functionality was modified. No authentication, PublicationManager ownership/transfer, Paystack, membership, article purchase, environment file, or database configuration code was changed.

## 3. Backend implementation

New Django app `apps.products` registered as `apps.products.apps.ProductsConfig`.

### Product model

`Product` in `backend/apps/products/models.py` with fields:

- `name`
- `slug` (unique, auto-generated from name when blank, duplicate-safe suffix)
- `short_description`
- `full_description`
- `product_type`: `PHYSICAL`, `DIGITAL`, `SERVICE`
- `cover_image_url` (follows existing editorial-library path or credential-free http/https URL convention)
- `price` (decimal, 2 places, minimum 0)
- `currency` (three-letter code, normalized uppercase in serializer)
- `sku` (optional reference/SKU, duplicate check when provided)
- `availability`: `AVAILABLE`, `UNAVAILABLE`
- `status`: `DRAFT`, `PUBLISHED`, `ARCHIVED`
- `is_featured` (boolean)
- `published_at` (set when entering `PUBLISHED`, cleared when leaving `PUBLISHED`; client-supplied value ignored)
- `created_at`, `updated_at`

Server-side model `clean()` validates non-empty name, non-negative price, three-letter alphabetic currency, valid product type, availability and publication status. `save()` runs validation, generates slug when blank, and manages `published_at`.

### Serializers

- `ProductSerializer`: Studio read output with all fields.
- `ProductWriteSerializer`: create/update with field validation, slug uniqueness, SKU uniqueness (case-insensitive when non-blank), cover image validation, currency normalization, and model validation.
- `PublicProductSerializer`: public fields only; does not expose internal `status`, `created_at`, or `updated_at`.

### Views and permissions

- `StudioProductListCreateView` (`IsPublicationManager`):
  - GET supports filters: `status`, `availability`, `product_type`, `featured` (`true`/`false`/`1`/`0`), `search` (name, short description, SKU, slug), pagination (`page_size`, max 100).
  - POST creates a product; default status `DRAFT`; returns 201.
- `StudioProductDetailView` (`IsPublicationManager`): GET and partial PATCH. PATCH supports edit, publish/unpublish/archive via `status`, availability toggle via `availability`, and featured toggle via `is_featured`.
- `PublicProductListView` (`AllowAny`): only `PUBLISHED` products, featured first, paginated.
- `PublicProductDetailView` (`AllowAny`): only `PUBLISHED` products by slug; drafts and archived products return 404.
- `Product` registered in Django admin.

## 4. Frontend implementation

Feature layer in `frontend/src/features/products/`:

- `productTypes.ts` — TypeScript types for Studio and public products, payloads, filters and pagination.
- `productApi.ts` — API methods for Studio list/detail/create/update and public list/detail; snake_case/camelCase mapping (including `short_description`, `full_description`, `product_type`, `cover_image_url`, `is_featured`, `published_at`).
- `productQueries.ts` — React Query hooks and mutations (`useCreatorProducts`, `useCreatorProduct`, `useCreateProduct`, `useUpdateProduct`, public hooks) with Studio and public cache invalidation.

Studio pages:

- `StudioProductsPage.tsx` — Overview with search, status, product type, availability and featured filters; pagination; loading, empty and error states; product cards with cover, status/availability/featured badges, type, price, SKU, short description; actions Edit, Public page (when published), Publish, Unpublish, Archive, Restore draft, Mark available/unavailable, Feature/Unfeature; confirmation for unpublish/archive; action error alert.
- `StudioProductFormPage.tsx` — Create and edit form with Name, Slug, Product type, Short description, Full description, Cover image URL plus editorial library selector, Price, Currency, Reference or SKU, Availability, and Featured checkbox; client-side validation for name, price and currency; Save draft / Save changes; loading/error states; edit action bar with publication status controls, availability control, featured control and Public page link; live Product preview panel.
- `StudioProducts.css` — Responsive Studio product styles using existing Studio classes/variables, plus public product styles.

Public pages:

- `ProductsPage.tsx` — Published products listing with loading, error and empty states; cards with product type, featured badge, unavailable badge, price, short description and link to detail.
- `ProductDetailPage.tsx` — Public product detail with type, featured/unavailable badges, price, availability, SKU, cover, short and full descriptions, not-found handling, and a note that checkout is not available.

Routing/navigation:

- `App.tsx`: replaced Studio `/studio/products` coming-soon route with `StudioProductsPage`; added `/studio/products/new`, `/studio/products/:id/edit`, public `/products` and `/products/:slug`.
- `StudioLayout.tsx`: removed `isComingSoon` from Products sidebar item.
- `SiteHeader.tsx`: added "Products" link to `/products`.

## 5. API endpoints

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET, POST | `/api/v1/studio/products/` | Publication manager | List/filter/paginate products; create product |
| GET, PATCH | `/api/v1/studio/products/<pk>/` | Publication manager | View, edit, publish/unpublish/archive, toggle availability/featured |
| GET | `/api/v1/products/` | Public | Paginated list of published products only |
| GET | `/api/v1/products/<slug>/` | Public | Published product detail only |

Routes added in `backend/config/urls.py` and `backend/apps/studio/urls.py`. No existing endpoint was changed.

## 6. Files changed

### Created — backend

- `backend/apps/products/__init__.py`
- `backend/apps/products/apps.py`
- `backend/apps/products/admin.py`
- `backend/apps/products/models.py`
- `backend/apps/products/serializers.py`
- `backend/apps/products/views.py`
- `backend/apps/products/urls.py`
- `backend/apps/products/tests.py`
- `backend/apps/products/migrations/__init__.py`
- `backend/apps/products/migrations/0001_initial.py`

### Modified — backend

- `backend/config/settings.py` — added `apps.products.apps.ProductsConfig` to `INSTALLED_APPS`.
- `backend/config/urls.py` — added `/api/v1/products/`.
- `backend/apps/studio/urls.py` — added Studio product list/create and detail routes.

### Created — frontend

- `frontend/src/features/products/productTypes.ts`
- `frontend/src/features/products/productApi.ts`
- `frontend/src/features/products/productQueries.ts`
- `frontend/src/pages/StudioProductsPage.tsx`
- `frontend/src/pages/StudioProductFormPage.tsx`
- `frontend/src/pages/StudioProducts.css`
- `frontend/src/pages/ProductsPage.tsx`
- `frontend/src/pages/ProductDetailPage.tsx`
- `frontend/src/pages/StudioProductsPage.test.tsx`
- `frontend/src/pages/StudioProductFormPage.test.tsx`

### Modified — frontend

- `frontend/src/App.tsx` — Studio product routes and public product routes.
- `frontend/src/layouts/StudioLayout.tsx` — Products item no longer marked "coming soon".
- `frontend/src/components/common/SiteHeader.tsx` — added Products navigation link.

### Report

- `TASK_34_PRODUCTS_MANAGEMENT_REPORT.md`

## 7. Migration files created

- `backend/apps/products/migrations/0001_initial.py` — creates `Product` model and its fields, indexes and constraints. Generated with `manage.py makemigrations products --settings=config.test_settings` (exit 0).
- **Not applied to Supabase.** The live remote database has not been migrated. The `products_product` table does not exist there.

## 8. Test results

Backend tests used `--settings=config.test_settings` (isolated SQLite). Live Supabase data was not used.

| Check | Result |
|---|---|
| Focused backend product tests (`manage.py test apps.products --settings=config.test_settings`) | **PASS** — Ran 9 tests, OK |
| Full backend suite (`manage.py test apps.accounts apps.core apps.articles apps.events apps.memberships apps.products apps.promotions apps.studio --settings=config.test_settings`) | **PASS** — Ran 280 tests, OK (skipped=3) |
| Focused frontend product tests (`npx.cmd vitest run src/pages/StudioProductsPage.test.tsx src/pages/StudioProductFormPage.test.tsx`) | **PASS** — 2 files, 10 tests passed |
| Full frontend test suite (`npm.cmd run test`) | **PASS** — 25 files, 109 tests passed |

Backend tests cover:

- Manager create, edit, publish, unpublish, archive, availability toggle and featured toggle.
- Secondary manager listing with status, availability, product type, featured and search filters; invalid filters return 400.
- Draft and archived products excluded from public list and 404 on public detail; published unavailable products remain visible with unavailable status; public data does not expose `status`.
- Public list orders featured products first.
- Reader, ordinary creator, admin, inactive manager and anonymous users cannot use Studio product endpoints; unauthorized requests do not change data.
- Invalid name, negative/non-numeric price, invalid currency, invalid product type, invalid availability, invalid status, unsafe cover image URLs; valid editorial-library cover and normalized currency accepted.
- Slug uniqueness, case-insensitive SKU uniqueness, optional blank SKUs, client-supplied `published_at` ignored.
- Unpublishing and archiving hide products from public API.

Frontend tests cover:

- Product list loading, rendering, filters, empty and error states with retry.
- Publish, unpublish, archive actions and action error state.
- Availability and featured toggle controls in both directions.
- Form validation for name, price and currency.
- Product creation payload with descriptions, product type, editorial cover, price/currency normalization, SKU, availability and featured flag.
- Editing an existing product, publishing, availability and featured controls.
- Unpublish and archive from edit page.
- Loading, not-found/load error, and save API error states.

## 9. Lint and build results

| Check | Result |
|---|---|
| Frontend lint (`npm.cmd run lint`) | **PASS** — 0 warnings, 0 errors (124 files) |
| Frontend production build (`npm.cmd run build`) | **PASS** — `tsc -b && vite build` succeeded; JS 630.13 kB (gzip 163.58 kB), CSS 123.35 kB. Existing >500 kB chunk-size warning remains. |
| Django system checks (`manage.py check --settings=config.test_settings`) | **PASS** — System check identified no issues (0 silenced) |
| Migration consistency (`manage.py makemigrations --check --dry-run --settings=config.test_settings`) | **PASS** — No changes detected |

## 10. Browser verification

Checked against the already-running local servers at `http://localhost:5173/` and `http://127.0.0.1:8000/`.

| Verification item | Result | Evidence |
|---|---|---|
| Local frontend serves `/products` | **PASS** | HTTP 200; page rendered in the browser panel. |
| Public `/products` page renders heading, description and error state | **PASS** | Browser showed "Products" heading, "Books, editions, digital downloads and services from the publication.", then the alert "Products are temporarily unavailable. Please try again later." with a "Try again" button. |
| Backend health endpoint | **PASS** | `/api/health/` returned HTTP 200. |
| Studio `/studio/products` unauthenticated access gate | **PASS** | Browser navigated to `/studio/products` and redirected to `/login?next=%2Fstudio%2Fproducts` with the login form. Studio products API returned HTTP 403 without authentication. |
| Public products listing with live published data | **BLOCKED** | Live `/api/v1/products/` returned HTTP 500 because migration `products.0001_initial` is intentionally unapplied on Supabase, so the products table does not exist there. |
| Public product detail page with live product | **BLOCKED** | No published product can exist in the live database until the migration is applied. |
| Authenticated Studio product create/edit/publish/availability/featured browser flow | **BLOCKED** | No PublicationManager credentials were available; creating accounts in Supabase is prohibited; live migration is not allowed. |
| End-to-end persistence against live Supabase | **BLOCKED** | By design: migration is unapplied and live records must not be changed. Persistence is verified only against the isolated SQLite test database; frontend flows are verified with mocked API responses in tests. |

## 11. Known limitations

- No checkout or payment processing is implemented. Public product pages show a note that checkout is not available yet.
- Public API shows published products even when availability is `UNAVAILABLE`; the UI labels them "Currently unavailable" so readers can see status without hiding the published record.
- SKU uniqueness is enforced when a non-blank SKU is supplied; multiple products may have blank SKUs because the reference/SKU is optional.
- Public product pages have backend API tests and the public listing error state was checked in the browser. No dedicated frontend unit tests were added for the public product pages.
- The live database still needs `products.0001_initial` applied by an authorized deployment process before products can be stored there. This task did not apply it.
- The frontend production build still reports the pre-existing main-bundle chunk-size warning.

## 12. Blockers and remaining work

- **BLOCKED:** Live public products listing/detail with real data (products table not present on Supabase; migration unapplied).
- **BLOCKED:** Authenticated Studio product management browser verification (manager credentials unavailable and live migration prohibited).
- **BLOCKED:** Full live end-to-end persistence against Supabase for the same reasons.
- **Not verified live:** Visual layout, responsiveness and interactive Studio product controls were tested with mocked API calls and by build/lint/test checks, not in an authenticated browser session.
- No task requirements remain unimplemented in code. Backend and frontend automated tests, Django checks, migration consistency, lint, production build and public error-state browser rendering all passed. Applying the migration and running live browser checks remain deployment/verification steps for an environment where that is allowed.
