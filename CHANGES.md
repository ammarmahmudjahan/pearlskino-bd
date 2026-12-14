## v5.2.0-courier (copy, not live)
Courier integration version. Staging only until you have tested it. See SKY-NOTES.md.

* **Couriers window** in admin: keys, enable/disable, test mode, "Save & test" for Steadfast, Pathao, RedX, eCourier (Paperfly and Carrybee are slots until their API documents arrive). Rules (auto-pick / fixed / priority), fraud settings, tracking emails, daily digest, hourly sync trigger, Steadfast webhook.
* **Fraud check** per courier and combined, cached 14 days, optionally at checkout. Auto-flag repeat returners (never blocks).
* **Orders**: second phone, district (auto-detected), COD amount, weight, courier choice + courier instruction; filters by courier, parcel status, risk, booked/not, location, "customer not told"; select all matching; book many with one courier or one per order; A4/thermal labels with QR; "I told them" and WhatsApp/email "Tell customer" bar; red highlight when a customer has not been told.
* **Add many orders**: paste from Excel/Sheets, paste Facebook/Messenger text, upload CSV/Excel, type in a table. Checked before saving, safe to resend (no duplicates), logged in the Bulk Orders tab.
* **Customer tracking**: by order number + phone, by tracking ID (QR on label opens it), or by name + phone. Live courier status, "Order again" button. Status emails go out on key courier events.
* **Reports**: needs-attention list, return/RTO rate per courier and district, COD collected vs paid out.
* Checkout: second phone, email nudge. New sheet tabs: Courier Areas, Bulk Orders (plus Customer Risk, Courier Log, Landing Pages from v5.1). API_VERSION 5.2.0-courier. Backend self-test: `node local-backend/test-courier.js` (210 checks against fake couriers).

---

## v5.1.0-sky (copy, not live)
Risk score, Steadfast courier booking + status sync + health, landing pages. See SKY-NOTES.md.

# What changed (v4 → v5: one workbook for everything)

* **The Google Sheet is now the single source of truth.** The Business Manager workbook (Settings, Products, Batches, Batch Plan, Purchases, Sales Log, Inventory, Batch Review, Expenses, Investments, Dashboard) and the shop share the same tabs. Edit a price, stock, status, visibility, name or picture in the sheet and it reaches the storefront and admin within seconds (installable edit trigger + 5-minute safety tick + short cache). Edit in admin and the same cells change in the sheet; formula columns are never overwritten and rows are never deleted.
* **Products tab = shop catalogue** (header on row 4, pictures/brand/description/variants/videos in extra columns). Status `Active` sells; `Idea / Inactive / Paused / Discontinued` does not. Visibility `Visible` shows; `Hidden / Draft / Deleted` does not. New products can be kept `Idea` + `Hidden`.
* **Sales Log** gets one row per order item from website orders and Google-Form orders (status, payment, delivery mapped), and sales typed by hand reduce Products stock. Receiving a purchase adds stock and sets the real average cost.
* **Finance page** now reads the workbook: sales and real profit (this month / all time), by channel, top products, stock value, cash estimate. Numbers are identical to the sheet's Dashboard (tested cell-by-cell). "Sync with sheet" button.
* **Product editor**: Supplier price, Shipping category, Supplier link (finance permission only).
* `importLegacyProducts()` copies products from an old "Products (old)" tab into the new Products tab (existing ones are never touched).
* Cache default 120 s (was 600 s). `API_VERSION` 5.0.0.

---

# What changed (v3 → v4)

## Backend `src/admin/Code.gs` (v4.0.0, ~6.6k lines)
* **Customers sheet** – customers live in their own table (built automatically from old orders/accounts). Deleting/trashing orders never touches customers; explicit *Delete customer* (with restore). Segments VIP / inactive / new; broadcast offer with dry-run.
* **Media** – up to 5 videos per product (YouTube, Facebook, Drive, uploaded file), review-photo upload, separate Drive folders, image/thumb handling.
* **Speed** – CacheService for public reads, cache is cleared on every save.
* **Shop features** – abandoned carts (+ reminder template), back-in-stock requests (+ auto email when restocked), welcome coupon, bought-together, urgency threshold, free-delivery bar, draft status, product clone, bulk product actions, per-product low-stock + daily digest, invoice / packing-slip data, sitemap + product share data.
* **Reports** – repeat rate, cancel rate, items per order, categories, weekdays, area-wise revenue, best by revenue.
* **Fix**: island limit 1 was silently raised to 2.

## Storefront
* Proper shopping-cart icon; favourites only for logged-in accounts (guest → login prompt → product auto-saved after login).
* Home islands for New / Trending / Featured / Deal with editable titles; recently viewed.
* Image compression everywhere (Google CDN sizes + client-side compression for uploads + smaller logo/embedded image), responsive `srcset`, lazy loading, client data cache (stale-while-revalidate), code splitting, long-cache headers.
* Product page: gallery with ▶ video thumbs, only-N-left, related + bought-together, sticky mobile Add-to-cart bar, out-of-stock badge + *Notify me*, review photos.
* Cart: free-delivery progress bar, coupon box, first-order welcome coupon.
* Header: live search. Track page: progress timeline.
* SEO: per-product title/description/OG share cards (`api/share.js`), `sitemap.xml`, `robots.txt`. PWA: manifest, safe service worker, icons. Facebook Pixel / GA4 events.

## Admin
* Sidebar fully expanded (no inner scrollbar). New Photos & videos manager. Customers, Abandoned carts, Waiting customers pages. Orders date filter / bulk status / print. Product sort, Draft, Clone, Bulk actions. Dashboard + Reports extensions. Review photos in Inbox. New Settings: Home islands, Shop features.

## Files added
`api/*`, `vite.config.js`, `public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`, `src/lib/{img,compress,video,search,recent,couponStore}.js`, `src/hooks/{useCoupon,useTogether,useCatalog}.js`, `src/admin/{MediaManager.jsx,printing.js,pages/Abandoned.jsx}`, `src/v4.css`.
