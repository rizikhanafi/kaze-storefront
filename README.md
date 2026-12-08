# Kaze

A minimalist e-commerce storefront built with Astro, React islands, Tailwind v4, Lenis and GSAP. It ships with a curated demo catalog and is wired for headless WooCommerce: set three environment variables and the same pages render live products instead.

## Stack

| Layer | Choice |
|---|---|
| Framework | Astro 7, `output: 'static'`, directory format |
| Interactivity | React 19 islands via `@astrojs/react` |
| Styling | Tailwind CSS v4 through `@tailwindcss/vite`, design tokens in `src/styles/global.css` |
| Motion | GSAP 3 with ScrollTrigger, Lenis smooth scroll driven by the GSAP ticker |
| Components | Hand-written React components following magicui, 21st.dev and reactbits patterns |
| Icons | `lucide-react` |
| Type | Montserrat Variable for display, Inter Variable for body, both self hosted |

## Design tokens

| Token | Value |
|---|---|
| Paper (page background) | `#FCF8F8` |
| Ink (text and dark surfaces) | `#41444B` |
| Display font | `Montserrat Variable` |
| Body font | `Inter Variable` |

The palette is monochrome by design: no orange anywhere in the build.

Copy rules, checked across source and the built output:

- No em dashes (U+2014) or en dashes (U+2013). Use a comma, a colon or a full
  stop instead.
- No diagonal arrow glyphs (U+2197, the up-right arrow).
- Status colours stay neutral. Order stages use ink, mist and red for terminal
  states, never amber or orange.

The only arrow character in the project is the right arrow (U+2192), and it
appears just twice in this file to show the order status progression
(Pending payment → On hold → Processing → Completed). The UI itself renders
progress as a stepped timeline, not as arrow glyphs.

```bash
npm run lint:copy   # fails if a banned dash, arrow or orange token is added
```

## Routes

| Route | Purpose |
|---|---|
| `/` | Home: hero, marquee, category showcase, new arrivals, editorial blocks, studio statement, newsletter |
| `/shop` | Full catalog with category filters and sorting |
| `/shop/[collection]` | Audience (`men`, `women`, `kids`), `new`, and one page per category |
| `/product/[slug]` | Product detail with gallery, colour and size pickers, quantity, add to bag, customer reviews, related pieces |
| `/cart` | Cart with quantity editing and a checkout hand off |
| `/checkout` | Three step checkout with promo codes; redirects to `/login` when signed out, then places a real WooCommerce order |
| `/account` | Order history with received status, and editable profile details |
| `/about` | Studio story |
| `/contact` | Contact details and message form |
| `/login` | Sign in and sign up, with `?next=` to return to checkout |
| `/info/[topic]` | `shipping`, `returns`, `size-guide`, `repairs`, `privacy` |
| `404` | Fallback |

## Getting started

```bash
npm install
npm run dev
```

The storefront runs immediately on the demo catalog. No configuration is required.

```bash
npm run build     # static build into dist/
npm run preview   # serve the build
npm run check     # Astro and TypeScript diagnostics
```

## Connecting WooCommerce

Copy `.env.example` to `.env` and set:

```env
WP_URL=https://your-wordpress-site.com
WC_CONSUMER_KEY=ck_xxxxxxxxxxxxxxxx
WC_CONSUMER_SECRET=cs_xxxxxxxxxxxxxxxx
WC_CURRENCY=USD
SITE_URL=https://your-frontend-domain.com
```

Create the keys in WordPress under **WooCommerce > Settings > Advanced > REST API**, with **Read** permission.

`isLiveStore` in `src/lib/woocommerce.ts` requires all three of `WP_URL`, `WC_CONSUMER_KEY` and `WC_CONSUMER_SECRET`. When they are present, `src/lib/store.ts` serves WooCommerce data. When any is missing, the demo catalog is used, so the site never breaks because of a missing credential.

Endpoints consumed:

- `GET /wp-json/wc/v3/products` for the catalog and single products
- `GET /wp-json/wc/v3/products/categories` for categories
- `GET /wp-json/kaze/v1/product-ratings` for the rating each product page displays
- `GET /wp-json` for site name and description

Notes on the adapter:

- Prices arrive as decimal strings and are stored in minor units (cents) throughout.
- HTML entities are decoded and tags stripped for titles and descriptions.
- `WP_INSECURE_TLS=true` disables TLS verification for local WordPress instances with self-signed certificates. Never use it in production.
- Data is fetched at build time. Rebuild the site after editing products, for example from a deploy hook or a WordPress webhook.

### What a static build freezes

`output: 'static'` renders each page once. Anything a page reads in its
frontmatter is baked into the HTML, so these stay at their build-time value until
the next build:

- Product name, description, images, colours and sizes
- The price and stock badge shown on product pages and cards
- The star rating in the product header, the product cards and the JSON-LD
- The catalog on `/shop`, the home page and every collection page
- **Which routes exist**: `getStaticPaths` enumerates products and categories at
  build time, so a new product has no page and a deleted one keeps a live page
  until a rebuild

Fetched in the browser on every load, so always current: the review list,
cart, checkout totals and order placement, and the account area.

Checkout is deliberately immune to a stale catalog: it re-prices the whole bag
through WooCommerce before showing a total and before charging, so an out of date
build cannot cause a wrong charge. See
[Totals are priced by WooCommerce](#accounts-and-checkout).

Reviews are the one visible seam. The header rating is baked while the review
list is live, so a review posted after a build shows in the list before the
header count catches up. Rebuild, or add a deploy hook, to close that gap.

### Ratings come from the reviews the page actually shows

WooCommerce's `average_rating` and `rating_count` cover **every** approved review. The
storefront only displays reviews backed by a completed order, so the raw totals can
claim a rating that the review list below does not contain.

To prevent that, `wc/v3` supplies the catalog but the displayed rating is overridden
from `/wp-json/kaze/v1/product-ratings`, which derives its average and count from the
same filtered list the review section uses. The product header, the product cards, the
JSON-LD `aggregateRating` and the review list therefore always agree.

If that route is unreachable the build still succeeds and falls back to WooCommerce's
totals, with a warning in the build log.

`aggregateRating` is only emitted when there is at least one review. Schema.org
requires a positive `reviewCount`, so a product with no reviews gets no rating block
rather than the invalid `ratingValue: 0, reviewCount: 0`.

In development `getProducts()` caches the catalog for 5 seconds, so edited products and
new ratings appear on refresh. A production build caches for the whole build.

### Product mapping

The adapter reads three WooCommerce global attributes, so products need them to render with the right filters and pickers:

| Attribute | Values | Used for |
|---|---|---|
| `Gender` | `Men`, `Women`, `Kids`, `Unisex` | `/shop/men`, `/shop/women`, `/shop/kids` |
| `Size` | `XS`..`XL`, waist sizes, shoe sizes, `One size` | Size picker |
| `Color` | `Ink`, `Paper`, `Stone`, ... | Colour swatches, hex resolved by name |

Category slugs must match the storefront collections (`tshirt`, `hoodie`, `pants`, `jacket`, `shoes`, `suits`, `shirt`, `short`, `accessories`). A product's `featured` flag becomes the *bestseller* badge, and an active sale price becomes the *sale* badge.

## Local WordPress on Local by Flywheel

This repo is wired to a Local site named `eshop` at `https://eshop.local`. One command configures it:

```powershell
npm run setup:local
```

That script:

1. checks the site answers and that WooCommerce is active
2. sets the site title and tagline to Kaze
3. installs the auth mu-plugin and the JWT Auth plugin
4. creates a WooCommerce REST API key with read/write permission
5. writes `.env` with `WP_URL`, the keys and `WP_INSECURE_TLS=true`
6. verifies the store reads back over the API

It is idempotent. Re-running rotates the API key and recopies the mu-plugin, so nothing is duplicated.

**It does not create products.** The catalog seeder was removed from this repository, so populate WooCommerce yourself (wp-admin, or your own import script) before expecting a live catalog. With no credentials at all, `src/lib/store.ts` falls back to the demo catalog in `src/lib/catalog.ts`, so the site still runs.

| Command | Purpose |
|---|---|
| `npm run setup:local` | Wire WordPress: mu-plugin, JWT, REST key, `.env` |
| `npm run wp -- <args>` | Run wp-cli against the Local site, e.g. `npm run wp -- plugin list` |
| `npm run test:e2e` | Drive the full auth → checkout → account → review flow in a real browser |
| `npm run cleanup:e2e` | Delete the accounts, orders and reviews the e2e suite created |

### Why the scripts use Local's PHP

Local runs MySQL on a random port and generates a `php.ini` that points `mysqli.default_port` at it. The system PHP (for example XAMPP) cannot reach the database, so `scripts/wp.ps1` always drives wp-cli with Local's PHP binary and Local's generated `php.ini`. It also sets `WP_CLI_CONFIG_PATH` to Local's own wp-cli config.

Media is imported through wp-cli rather than the REST API, because WooCommerce consumer keys do not grant `upload_files` and `wp/v2/media` rejects them with `401`. That importer is not part of this repository. If you write one, note that `media_handle_sideload()` **moves** the file it is handed, so stage a temp copy first. Passing real `public/assets/images` paths would delete the repo's own images. If that ever happens, `npm run restore:images` recovers them from the WordPress media library.

Secrets live in `.env` and `.wc-key.json`; both are gitignored.

### Checking images

```powershell
npm run check:images                      # dev server on :4321
npm run check:images -- http://localhost:4321 /shop
```

Loads each page in a real browser, forces lazy images to fetch, and reports any `<img>` the browser could not decode (`naturalWidth === 0`) plus any image request that failed. A server returning `200` is not enough: TLS trust, CSP and decode errors only show up in the browser.

## Where things live

| Path | Purpose |
|---|---|
| `src/config.ts` | Store settings, brand, navigation, socials, trust points |
| `src/lib/types.ts` | `Product`, `Category`, `CartLine`, `StoreSettings` and friends |
| `src/lib/catalog.ts` | 18 demo products and 9 demo categories |
| `src/lib/woocommerce.ts` | WooCommerce REST adapter and payload mapping |
| `src/lib/store.ts` | Single data entry point used by every page |
| `src/lib/cart-store.ts` | localStorage cart with a `kaze:cart` event broadcast |
| `src/lib/coupon-store.ts` | Applied promo codes, remembered so a cart rebuild does not drop them |
| `src/lib/auth.ts` | Sign in, sign up, token verification and session refresh against WordPress |
| `src/lib/auth-store.ts` | Customer session in localStorage, subscribed to by islands |
| `src/lib/account.ts` | Customer-scoped account client: orders, order detail, profile |
| `src/lib/store-api.ts` | WooCommerce Store API client used for headless checkout and coupons |
| `src/lib/client-config.ts` | `PUBLIC_`-prefixed env values safe for the browser bundle |
| `src/lib/info-topics.ts` | Copy for the help pages |
| `src/lib/store-notice.ts` | Reads WooCommerce's store notice for the announcement bar |
| `src/styles/global.css` | Design tokens, typography, buttons, fields, motion utilities |
| `src/scripts/motion.ts` | Lenis and GSAP setup, reveals, parallax, header behaviour |
| `src/components/ui/` | Marquee, BlurFade, NumberTicker, Portal, useOverlay |
| `src/components/site/` | Header, footer, announcement bar, session keeper, cookie notice, home sections |
| `src/components/shop/` | Product grid, product detail, cart, checkout, account, order detail, auth form and auth gate |
| `wordpress/mu-plugins/` | `kaze-auth.php`: register, session refresh, gateway list, account, reviews, CORS. Copy it into `wp-content/mu-plugins` |
| `public/assets/images/` | Demo photography |

## Cart behaviour

The cart is framework agnostic. It persists to `localStorage` under `kaze-cart-v1`, broadcasts changes on the `kaze:cart` window event, and opens the drawer on `kaze:open-cart`. Any island can subscribe through `cart.subscribe`. This keeps the drawer, the cart page and the checkout summary in sync without a shared React tree.

Overlays render through `src/components/ui/Portal.tsx` because the sticky header uses `backdrop-filter`, which would otherwise clip fixed position children to the header box.

### No invented money in the cart

The drawer and the cart page show a **subtotal only**. They do not show shipping, tax or a grand total, and there is no "away from free shipping" progress bar.

That is deliberate. This store has no shipping zone and no tax rate configured in WooCommerce, so any figure would be invented. A previous version read `freeShippingThreshold`, `shippingFlat` and `taxRate` from `src/config.ts` and displayed the result as if it were real: a $30 item showed a $44.48 total while WooCommerce charged $30. Those settings are gone from the config.

Shipping and tax are calculated by WooCommerce at checkout, once an address exists. See [Totals are priced by WooCommerce](#accounts-and-checkout).

### Overlays

Every header overlay (mobile menu, search, cart drawer) uses `src/components/ui/useOverlay.ts`, which provides the four things a modal needs and which were previously hand rolled per component:

1. Escape closes.
2. The page behind cannot scroll.
3. Tab is trapped inside the panel.
4. Focus returns to the control that opened it.

Each panel carries `role="dialog"` and `aria-modal="true"`. If you add another overlay, use the hook rather than copying one of the existing components: the mobile menu and search overlay used to have neither Escape-only handling nor scroll lock, while the cart drawer had both.

### Search and navigation

The header search box submits to `/shop?q=...`. `ProductGrid` reads that parameter and filters client side, scoring name, tagline, category, colour names and description, with every term required to match. It also mirrors edits back into the URL so a search is shareable and survives reload. A query with no matches shows a "No results for ..." notice with a clear action, never the unfiltered grid.

The search suggestion chips are built from real product categories at build time, so a renamed category cannot leave a dead chip behind.

Nav links carry `aria-current="page"` for the section you are in, derived from `Astro.url.pathname` in `Base.astro`.

## Accounts and checkout

Buying requires an account. The flow is:

1. A signed out visitor on `/checkout` is redirected to `/login?next=/checkout`.
2. They sign up or sign in. Accounts are real WordPress users with the `customer`
   role, so they also work in WooCommerce admin and the customer's order history.
3. The redirect returns them to checkout with the bag intact, then the order is
   placed against their account.

**Auth.** Sign in uses the [JWT Auth](https://wordpress.org/plugins/jwt-auth/)
plugin (`/wp-json/jwt-auth/v1/token`). Sign up uses `/wp-json/kaze/v1/register`,
a route added by `wordpress/mu-plugins/kaze-auth.php`. That endpoint exists
because WordPress core refuses `POST /wp/v2/users` to anonymous callers, and
shipping a privileged application password in a browser bundle would hand every
visitor admin rights.

**Orders.** Checkout posts to the WooCommerce Store API
(`/wp-json/wc/store/v1`), which keeps a server side cart and creates a real
order. The customer's JWT is sent as `Authorization: Bearer`, so the order is
attributed to their account rather than created as a guest order. `wc/v3` is
deliberately not used: it needs consumer key/secret credentials and rejects
customer tokens, so it can never run in a browser.

**Session storage.** The JWT lives in `localStorage` under `kaze-session-v1`,
read through `src/lib/auth-store.ts`. This is what lets the storefront stay a
static build. It is appropriate for local development, but a token in
`localStorage` is readable by injected JavaScript, so a production deployment
should move to an SSR session cookie.

**How long a session lasts.** The JWT Auth plugin hardcodes a ten minute token
lifetime, which is unusable on a storefront: a shopper who browses for twenty
minutes is signed out mid checkout. Two things fix that:

1. `kaze_jwt_lifetime` in `wordpress/mu-plugins/kaze-auth.php` raises the
   lifetime to **thirty days**, matching the refresh token lifetime the plugin
   already uses.
2. `src/components/site/SessionKeeper.tsx`, mounted on every page, verifies the
   stored token and trades it for a fresh one while the customer is active. The
   renewal is throttled to once a day by `kaze-session-renewed-at`, and retried
   when the tab regains focus. The route behind it is `POST /kaze/v1/session`,
   which only reissues a token for the user the presented token already proves.

The practical result: you stay signed in for as long as you keep visiting, and
for thirty days after you stop. The session ends when you sign out or clear the
browser's cookies and site data. It is a longer session, not an immortal one.

`SessionKeeper` only signs a customer out when WordPress actually rejects the
token. A network or 5xx failure leaves the session alone, because being signed out
over a dropped connection is worse than a stale token.

**Cookies and stored data.** `src/components/site/CookieNotice.tsx` shows a
notice on first visit and can be dismissed, which is remembered under
`kaze-cookie-notice-v1`.

It is a notice, not a consent gate, and that is deliberate: every key this
storefront writes is strictly necessary (bag, session, notice dismissal), and
there is no analytics, advertising or third party tracking to consent to. A
blocking "Accept all" wall would be theatre. **If tracking is ever added, this
must become a real consent gate first.**

The copy is literal rather than boilerplate, listing the three things actually
stored. "Clear stored data" removes the `kaze-` keys and reloads, so it really
does empty the bag and sign the customer out rather than only hiding a banner. It
only touches this storefront's own keys, not the whole origin.

The notice links to `/info/privacy`, which documents the storage keys, retention
and removal. Keep that page and the notice in step with `src/lib`.

**Payment.** Checkout needs an enabled WooCommerce gateway. Only **Direct bank
transfer** is enabled by default, which creates an `on-hold` order and expects a
manual transfer; no card is charged. Enable a real gateway under
WooCommerce > Settings > Payments to take money.

**Totals are priced by WooCommerce, not by the browser.** The bag in
`localStorage` stores the price that was current when the item was added, and on
a static build that figure can be older than the store. Showing it next to a
Place order button would mean displaying one amount and charging another.

So the summary never trusts the stored price:

1. On load, and whenever the bag or the address changes (debounced), the bag is
   pushed into a Store API cart and the address is applied with
   `cart/update-customer`. Re-adding each line by product ID forces WooCommerce
   to re-price it from the live product.
2. The summary renders `totals.total_items`, `total_shipping`, `total_tax` and
   `total_price` from that response. Line prices come from `line_total`. Each
   price element carries `data-priced-by="store"` once the store has answered.
3. Amounts are converted with `storeAmountToCents()`, which respects
   `currency_minor_unit`. That unit is **not** always 2: this store reports `0`,
   so `"60"` means sixty dollars, not sixty cents. Hardcoding a divide by 100
   silently under-reports every price.
4. If the store price differs from the price in the bag, a notice lists the old
   and new figure before the customer pays.
5. `checkout` sends `expected_total`, the total that was on screen. WooCommerce
   compares it with the recalculated order total and refuses with HTTP 409
   `woocommerce_rest_checkout_total_mismatch` if the order would cost more. The
   customer sees the new total and confirms again rather than being charged
   silently.
6. The confirmation screen reads the order back from `kaze/v1/account/orders`
   and shows the charged total. The Store API's checkout response does not
   include the order total, and the figure on screen was only a quote, so the
   confirmation quotes WooCommerce's own number instead of repeating it.

Shipping is shown as "Calculated by the store" until an address is complete
enough to validate, rather than inventing a number.

There is no local fallback for shipping or tax. `freeShippingThreshold`,
`shippingFlat` and `taxRate` used to sit in `src/config.ts` and fed a fake local
estimate, which is how a $30 item once displayed a $44.48 total while WooCommerce
charged $30. They are gone. Before the store answers, only the subtotal is
estimated, and the delivery and tax rows say they are calculated by the store.

### Promo codes

The checkout summary has a promo code field. Codes are **validated by
WooCommerce**, never by a pattern in the browser: only the store knows whether a
code exists, has expired, applies to this bag, or has already been used.

- `applyCoupon()` and `removeCoupon()` call `cart/apply-coupon` and
  `cart/remove-coupon` on the Store API, and the response carries both the
  applied coupon and the recalculated totals. The discount row and the total come
  from that response, not from local arithmetic.
- Rejections are shown in WooCommerce's own words, cleaned by
  `cleanStoreMessage()`. Raw messages arrive HTML escaped, so without that step
  the customer reads `Coupon &quot;nope123&quot; cannot be applied`.
- The discount appears as a separate row (`data-testid="checkout-discount"`), and
  each applied code gets a chip with a remove button.
- Codes are remembered in `localStorage` under `kaze-coupons-v1` and re-applied
  after every cart rebuild, because the rebuild empties the cart to force
  re-pricing and that drops coupons. They are re-applied, not assumed: a code the
  store no longer accepts simply fails to come back and is dropped from the list.
- Cart mutations are serialised through `withCartLock()`. Every write starts by
  emptying the cart, so an address-triggered rebuild overlapping a coupon apply
  would otherwise lose one of the two.
- `expected_total` covers discounts too: the figure sent at checkout is the
  discounted total the customer saw, so a code silently falling off would fail the
  order rather than overcharge.

The code the announcement bar advertises, `STILL10`, is created by
`scripts/create-demo-coupons.php`, along with `WELCOME5` and an expired
`EXPIRED20` for testing the rejection path.

### The announcement bar

The bar at the top of every page follows **WooCommerce's store notice**, so the
message is edited in wp-admin rather than in code:

**Appearance > Customize > WooCommerce > Store Notice**, tick *Enable store
notice*, and type the message.

Why a custom route is needed at all: WooCommerce ships exactly this feature, but
it renders through `woocommerce_demo_store()` hooked to `wp_body_open`. That hook
only fires inside the active WordPress theme, and a static Astro build never
loads that theme, so the native banner can never appear. `GET
/kaze/v1/store-notice` exposes the same option to the storefront instead.

How it fits together:

- `src/components/site/AnnouncementBar.astro` passes `store.announcement` from
  `src/config.ts` as a **fallback**, which is rendered into the static HTML. The
  bar is therefore readable before JavaScript runs and still works with it
  switched off.
- `AnnouncementBar.tsx` is an island that fetches the live notice and swaps the
  text in. That is what makes edits appear on the next reload with no rebuild.
- If WordPress is unreachable the fallback stays. A store notice is not worth a
  blank bar or an error message at the top of every page.
- If the notice is switched off in wp-admin the whole bar disappears, including
  its background. The wrapper lives inside the island for that reason: hiding
  only the text would leave an empty dark strip.
- The text is rendered as a text node, never as HTML. WooCommerce sanitises the
  option with `wp_kses_post`, so it may contain markup, but the route strips it,
  which keeps `set:html` and its injection surface out of the frontend.

**There is deliberately no cross-page cache.** An earlier version cached the
notice in `sessionStorage` for a minute, which meant editing the text and
refreshing still showed the old banner, and switching it off left it on screen.
Being correct the moment you reload is the entire point of moving the text into
wp-admin, so the notice is fetched per page view. The payload is one short
string.

**The countdown is no longer invented.** It used to tick down to midnight every
night and reset, so the bar permanently claimed the offer was about to end. The
route now reports `ends_at` only when a coupon *named in the notice* genuinely
expires in the future, and the countdown appears only then. It shows days when
the deadline is more than a day away. A code that does not exist, or has already
expired, produces no countdown, so the timer cannot be attached to a promise the
store will not keep.

Setting the notice from a terminal, without opening a browser:

```powershell
.\scripts\wp.ps1 option update woocommerce_demo_store_notice "New message here"
.\scripts\wp.ps1 option update woocommerce_demo_store yes
```

One caveat worth repeating: the notice field is plain text with no awareness of
coupons. If it mentions a code, that code still has to exist in WooCommerce, or
the bar will promise a discount that fails at checkout.

Note the promo field is deliberately **not** a nested `<form>`. HTML does not
allow nested forms, so the inner one is dropped and its Apply button does
nothing. Enter is handled on the input instead, and it never submits the
checkout.

**Validation.** The checkout form validates each field in the browser before it
posts anything, and shows the message directly under the input that needs
attention:

- Name, street address and city must have a minimum number of characters.
- Email must look like an address.
- Postcode must match the selected country's format, 5 digits for the US and
  6 digits for Nigeria, so a US country with a Nigerian postcode is caught
  before the request.
- Country, and state when the country has subdivisions, must be selected.
- A payment method must be chosen.

This exists because WooCommerce reports a bad address as
`Invalid parameter(s): billing_address, shipping_address`. That message names
REST parameters, not the field the customer can fix, so the storefront never
shows it. If the server still rejects an address, the `details` object on the
error (`invalid_postcode`, `invalid_state`, …) is mapped back onto the matching
input by `addressErrors()` in `CheckoutView.tsx`. The first invalid field is
focused, and the notice clears as soon as the customer edits that field.

### Product reviews

Each product page has a reviews section below the product detail:

- A rating summary (average and count) computed from the same set of reviews
  that is displayed, so the stars always describe what the customer can read.
- Reviews with author, date, stars and content. **Verified purchase** appears
  only when the reviewer actually bought that product. The server checks the
  reviewer's order line items, ignoring cancelled/refunded/failed orders. The
  browser never decides the badge.
- A form for signed in customers: 1-5 stars and 10-2000 characters, one review
  per product per customer. Signed out visitors can read reviews and get a link
  back to the same product after logging in.

**Reviewing from the order history.** `/account` is where a customer can see an
order is complete, so that is where the review action lives. Expanding a
completed order lists its items, and each one that is still unreviewed gets a
**Write a review** button that opens the form in place. The customer never has
to remember the product, find it in the shop and open the form themselves.
Lines already reviewed show *You reviewed this*; lines in an order that is not
completed yet say reviews open once the order is completed. Both surfaces post
to the same endpoint and share one form component
(`src/components/shop/ReviewForm.tsx`), so validation and messaging cannot drift
apart.

Reviews require a **completed** order for that product:

- A review is only accepted once the customer has an order for that product with
  status `completed`, the point at which the item has been delivered and
  received. Pending, on hold, processing, cancelled, refunded and failed orders
  do not qualify, so a review cannot be written before the goods arrive.
- Only ratings backed by a completed order are returned by the API. Approved
  review comments that do not meet that bar are filtered out, so the storefront
  never shows a rating from someone who has not received the product.
- `GET /reviews` returns `can_review` and `has_reviewed` for the signed in
  customer, and the form is replaced with "You can write a review once your
  order for this product is completed and received" until the order reaches
  `completed`. The orders endpoint returns the same flags per line item, which
  is what drives the account page button.
- `POST /reviews` enforces the same rule server side and answers `403`
  `kaze_order_not_completed` if the browser tries anyway. The check is on the
  order line items, so buying a different product does not unlock this one.

Reviews are WooCommerce `review` comments, so they show in wp-admin and count
towards the real product rating. The endpoints are
`GET|POST /wp-json/kaze/v1/products/<id>/reviews` in the mu-plugin. The POST
route uses `wp_allow_comment()` so WordPress moderation and flood protection
still apply. It fills in `comment_date`/`comment_date_gmt` and runs
`wp_filter_comment()` first: calling `wp_allow_comment()` directly skips the
step `wp_new_comment()` normally performs, and without a timestamp the flood
check compares against an empty date and rejects every review a customer writes
after their first. The local setup disables "first comment must be previously
approved" because moderation itself is off, so a customer's review publishes
immediately. If an admin enables moderation later, the form tells the customer
their review is awaiting approval instead of claiming it is live.

To exercise reviews locally, set the test order to `completed` first:

```powershell
.\scripts\wp.ps1 wc shop_order update <order-id> --status=completed
```

`src/lib/reviews.ts` is the browser client and `src/components/shop/ProductReviews.tsx`
renders the section.

### Account

`/account` is also behind the auth gate. It has two views:

- **Order history**: the customer's real WooCommerce orders, newest first. Each
  row shows the order number, date, what it contained, the total and a
  colour-coded status. Expanding a row shows a four-step timeline that follows
  WooCommerce's lifecycle,
  **Pending payment → On hold → Processing → Completed**, with the current
  stage highlighted and earlier stages ticked. Completed orders also list each
  item with a **Write a review** button, so reviewing happens where the customer
  can see the order is done.
  Cancelled, refunded and failed orders show a terminal message instead. The
  **Order received** badge appears only when the status is `completed`; an order
  awaiting payment or being processed never claims to have been received.
- **Edit details**: name, email and an optional new password, written back to
  the WordPress user and mirrored to WooCommerce's billing/shipping fields so
  future checkouts are prefilled. A blank password leaves it unchanged.

**What the expanded order shows.** Enough to answer "what did I buy, where is it
going, and how did I pay" without contacting anyone:

- The line items, with quantity and per unit price when there is more than one.
- A price breakdown. The subtotal, discount, delivery and tax rows appear only
  when they differ from the total, so a plain order is not padded with zeros.
  Coupon codes are shown against the discount.
- The billing address, and the delivery address. When the two match, the
  delivery block says so instead of repeating the whole address.
- The payment method, and whether it has actually been paid.
- The dates the order was placed, paid and completed.
- The customer's own note to the studio, if they left one.

Every figure is read from the order record as WooCommerce stored it. Nothing is
recalculated in the browser, so the account page cannot disagree with the
invoice the customer was emailed.

Two details in `kaze_order_address()` (mu-plugin) are worth knowing:

- Addresses are formatted by WooCommerce's own `get_formatted_address()`, not
  assembled by hand. Address layouts are per country: a US address puts the state
  and postcode on one line, a UK one does not. Formatting locally would drift
  from the confirmation email.
- `NY` and `US` are expanded to `New York` and `United States`, because state and
  country codes mean nothing to a customer reading their own order back.

**Internal order notes are never sent.** WooCommerce stores admin notes and
"Email sent" logs alongside anything the customer should see, and on this
version `wc_get_order_notes(['customer_note' => true])` does not reliably filter
them out. Rather than risk leaking an internal message, the endpoint exposes only
`get_customer_note()`, the note the customer wrote at checkout. There is an e2e
check that fails if admin note text ever reaches the page.

**Refunds and closed orders.** `get_total()` on a refunded order still returns
the original amount, so the endpoint sends `total_refunded` as well. A refunded
order shows a **Refunded** row, labels its total "Order total" rather than
"Total", and says plainly that nothing was charged. Without that, a fully
refunded $110 order displayed a $110 total that read as money still owed.

Closed orders (cancelled, refunded, failed) also stop offering a review, and say
the order was closed rather than "reviews open once this order is completed",
which would promise something that can never happen.

Both call `/wp-json/kaze/v1/account` and `/wp-json/kaze/v1/account/orders` in
the mu-plugin. Those routes use `is_user_logged_in()`, which JWT Auth sets from
the Bearer token on REST requests, and they scope everything by
`get_current_user_id()`. No customer ID is trusted from the browser.

`src/lib/account.ts` is the browser client; `src/components/shop/AccountView.tsx`
renders both views and `src/components/shop/OrderDetail.tsx` renders the expanded
order. The desktop header menu and mobile drawer link to it.

### Addresses and country data

WooCommerce validates an address against the *country's* rules: a postcode must
match that country's format, and a `state` must be a real subdivision of it. The
checkout form therefore loads its country and state options from
`/wp-json/kaze/v1/countries` rather than hardcoding anything.

Two details matter if you touch `src/components/shop/CheckoutView.tsx`:

- **Never hardcode the country.** The form used to always send `US`, so any
  customer outside the US was rejected with
  `Invalid parameter(s): billing_address, shipping_address`.
- **Always send `state`, even when empty.** For signed in customers WooCommerce
  merges the posted address *over the address stored on the account*
  (`wp_parse_args` in `Checkout::get_validated_address`). An omitted field
  silently inherits the old value, so leaving out `state` can combine a new
  country with the account's old state and fail validation.

Countries with no subdivisions (Great Britain, for example) get a free-text
state field that is not required; countries with them get a dropdown.

### CORS

The static storefront calls WordPress from a different origin, so
`wordpress/mu-plugins/kaze-auth.php` also:

- adds `Nonce` to `rest_exposed_cors_headers`, because the Store API requires it
  and WooCommerce does not expose it;
- adds the dev origins to `allowed_http_origins`, because the Store API replaces
  WordPress's CORS handler and will not send `Access-Control-Allow-Origin` for
  the first request, which has no cart token yet.

Both are limited to `localhost:4321` and `localhost:4322`. Filter
`kaze_allowed_origins` to change the list.

### Testing the flow

```bash
npm run dev            # in one terminal
npm run test:e2e       # in another
```

`scripts/e2e-auth-checkout.mjs` drives a real browser through the whole journey:
redirect when signed out, bag surviving the redirect, sign up, order placement,
the account page (order visible with received status, profile edit), a product
review with its verified-purchase badge, sign out, sign in, and rejection of a
wrong password. It deliberately checks out
with a **non-default country** (Nigeria) so the country/state validation path is
exercised, then confirms the order really stored that address. Before submitting
it enters a two-digit postcode and asserts that a specific field notice appears
and that the generic `Invalid parameter(s)` error does not. It also visits the
product page while the order is still on hold to confirm reviews are locked,
then completes the order and checks the review form appears.

It also covers the promo codes: an unknown code is rejected with WooCommerce's
own wording (and no HTML entities), `STILL10` discounts the order, an expired
code is refused, the code survives a reload, and the charged total is lower than
the pre-code total. And the session and consent behaviour: the token is in
`localStorage` rather than `sessionStorage`, its lifetime is at least a week, it
is rotated automatically while browsing, the cookie notice appears and stays
dismissed, and `/info/privacy` documents the stored keys.

It also checks the expanded order detail: both addresses are shown and match
what was entered at checkout, the payment method and unpaid state are shown, the
dates are present, the applied discount and charged total appear, and no
internal order note text reaches the page.

It also proves the announcement bar is driven by WordPress: it writes a new store
notice through wp-cli, reloads, and checks the bar shows the new text, then
switches the notice off and checks the bar disappears. The original notice is
restored in a `finally`, so a failed run cannot leave the store with test copy.

It exits non-zero on failure and creates a customer plus an order you may want to
delete afterwards.

The coupon checks need the demo coupons to exist:

```bash
.\scripts\wp.ps1 eval-file scripts\create-demo-coupons.php
```

It is idempotent, so running it again leaves existing codes alone.

```bash
npm run cleanup:e2e    # delete the accounts, orders and reviews it created
```

The cleanup finds accounts by the `e2e<timestamp>` / `co<timestamp>` names the
suite generates, so it never touches a real customer. It is safe to re-run.

## Motion

- Lenis is driven by `gsap.ticker`, with ScrollTrigger updated on every Lenis scroll event.
- `.reveal` elements lift in once on scroll.
- `.mask-line > span` headlines slide up. The stylesheet parks them at `translate3d(0, 105%, 0)` so text is hidden before hydration; GSAP resets the pixel axis before animating `yPercent`, otherwise the line settles a full line down.
- `[data-parallax]` images scrub gently with scroll.
- `[data-lift]` buttons nudge on hover.
- All of it is skipped when `prefers-reduced-motion: reduce` is set.

## Demo content

Photography comes from Unsplash and is stored locally in `public/assets/images/`. The demo catalog in `src/lib/catalog.ts` is the only place products are defined for the demo build, so swapping in real data means either editing that file or pointing the adapter at WooCommerce.

The cart and checkout are real: checkout creates a WooCommerce order via the
Store API. See [Accounts and checkout](#accounts-and-checkout) for how sign in,
the auth gate and order placement fit together.
