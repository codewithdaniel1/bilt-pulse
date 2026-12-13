# Efficiency and data continuity audit

Changes cover the current bilt-pulse checkout. No databases were reset or migrated destructively.

## Fixed

- Reload no longer deletes pickup records, hides server reservations, filters old receipts, or removes existing workspace storage.
- Member loads follow the account revision. Sidebar subscriptions preserve that revision. Points and offers retain separate errors; an offers success cannot hide a points failure. Connected accounts can refresh points without being told to sign in again.
- Receipt savings are calculated from the original and paid price instead of a frontend zero.
- The previous 12-entry neighborhood catalogue and its credited photos are restored. Merchant-dashboard workspaces and their aliases are excluded from automatically generated neighborhood offers. Their reservations still go through the server.
- Native lazy-loaded images replace canvas decoding, bitmap caches, resize observers, and inline photo data. Photos render inside initially closed merchant menus. Pancake pictures are no longer assigned to wraps and toast.
- Escape returns the map to a neighborhood overview after higher-priority dialogs and panels consume their own Escape actions.
- Five-mile Bilt discovery preserves distinct branches with the same name, shows import failures, and offers a real directory retry. The customer distance control supports five miles.
- Public research runs outside the account-data flow, with request coalescing, bounded caches, and a background progress endpoint. String fetches public menus and short attributed review excerpts. Google requests only a Place ID for outbound links. Exact item-image labels are required; missing matches stay empty.
- Image downloads use HTTPS, validate all resolved addresses, pin DNS resolution to a public address, reject redirects and SVG, enforce a byte limit, and serve content-hashed local files. Neither Bilt tokens nor provider keys are returned to the browser.
- Asset reads use asynchronous filesystem operations. Analytics converts transaction time once per ticket and groups competitor rows by SKU. Walking routes and map shading share bounded shortest-path trees.

## Measurements

Local seeded fixture, 13,936 tickets, medians of nine alternating runs after warm-up:

| Work | Before | After | Ratio |
| --- | ---: | ---: | ---: |
| Analytics | 320.6 ms | 202.8 ms | 1.58× |
| Transaction export | 261.2 ms | 187.2 ms | 1.40× |

Analytics, DST-window results, transaction output, and CSV matched the original exactly. A separate cold run of 36 routes plus three walk-time shading passes improved from 26.9 ms to 16.2 ms, with exact route and shading output parity. These are local fixture measurements, not end-user latency guarantees.

## Public sources

The checked-in dish snapshots link each item to [La Devozione](https://www.ladevozionenyc.com/menu/a-la-carte/), [Buddakan](https://buddakannyc.com/), or [Pastis](https://pastisnyc.com/). Wikimedia credits remain in `web/src/data/photo-credits.ts`. Research results retain menu, review, and image-source URLs.

## Verification and remaining limits

Run `npm test`, `npm run typecheck`, and `npm run build`. Regression coverage includes retained reservations, native merchant menu images, account-revision synchronization, points-error retention, route cache eviction, canonical OAuth host handling, private research routes, image bytes, public-address filtering, exact image matching, and attributed reviews.

Browser access was unavailable, so interactive camera behavior and the live Bilt OAuth callback could not be verified in the user's browser. Existing Bilt tokens remain in server memory and are cleared on server restart; reconnect using the registered origin. Do not mistake a local account display or a passing mock test for a verified live MCP connection.

Full public menu/photo imports require `STRING_API_KEY`; Google Place links optionally require `GOOGLE_MAPS_API_KEY`. Neither key was present in a checkout `.env` during this audit. Provider errors, unverified branches, missing prices, and unmatched photos remain explicit import statuses; the importer does not claim full coverage. Review excerpts depend on what the public search provider actually returns.

The Node process must restart to load the new backend routes. Database contents and browser orders are preserved. The repository has no project verification skill; `/create-verification-skill` would add a repeatable browser workflow.
