# PearlSkino "Sky" upgrade v5.2.0-courier - what is new and how to try it

Nothing here is live. This folder is a COPY of the stable v5 site. The stable zip is in VERSIONS\pearlskino-bd-v5-STABLE-before-skycommerce-2026-12-12.zip.

## Read this first: what is NOT proven
- Steadfast, Pathao, RedX and eCourier were tested only against pretend couriers (local-backend/fake-couriers.js). 210 offline checks pass, but the real services were never called.
- Pathao and RedX endpoints are written from memory/SDKs, eCourier from the PDF you gave me. Field names may differ in small ways. The Steadfast base URL is uncertain, so it is editable (Couriers > Steadfast > Advanced).
- Paperfly and Carrybee have no public API. Their cards only store keys. Send me Paperfly's API document and I will build it.
- No courier offers a "closest courier" API. Auto-pick uses: who covers the district, your priority order, then your own delivery results per district (needs 5+ parcels and a 10-point better rate).
- RedX has no fraud-check API, so it is skipped for fraud.
- Apps Script limits: about 100 emails/day, 20,000 courier calls/day, 6 minutes per run. Fraud check at checkout adds a few seconds; switch it off in Couriers > Rules.

## Where things are
- Couriers menu (new): Connections (keys + test), Rules, Needs attention, Return report, COD cash.
- Orders: filters, select all matching, Book with courier, labels + QR, Add many, "I told these customers".
- Order window: risk per courier, courier card (auto-pick reason, COD, weight, instruction, area fixer), Tell-customer bar.
- Storefront: /track (order number, tracking ID or name + phone, Order again), checkout second phone + email nudge.
- Keys live only in Script Properties, never in the site or GitHub.

## Try it safely (in order)
1. Local, no internet: `npm install`, then `npm run local`. Admin: owner / 62316231 (local only). Couriers are pretend.
2. Staging: paste src/admin/Code.gs into the STAGING Apps Script (never the live one), run setupPearlSkino once, deploy a new version.
3. In Vercel > Settings > Environment Variables set VITE_API_URL = the STAGING script URL for the "Preview" environment only.
4. Push to a branch (e.g. sky-test), never main. Open the preview link.
5. In staging admin: Couriers > enter keys > "Save & test" on each. Book ONE real test order per courier and check it in the courier's panel.
6. Couriers > Rules > install the hourly trigger. For Steadfast live pushes, copy the webhook address shown there.
7. Only when happy: ask me to prepare the live cut-over.

IMPORTANT: src/config/api.js still falls back to the LIVE script URL when VITE_API_URL is missing. Without step 3 a preview would talk to the live shop.

## Tests
`node local-backend/test-courier.js` (210 checks). Browser tests were run by hand against the local backend: Couriers page, filters, bulk booking, Add many (Facebook text), labels with QR, tracking by ID / name+phone, Order again, checkout.
