# Bilt Pulse

A hackathon MVP for helping a merchant fill a quiet stretch or sell extra inventory. One merchant publishes one time-limited offer. A nearby customer opts in, reserves an item and checks out in the same journey. The merchant sees the reservation and completion counts.

## Run locally

Use Node.js 24 or newer.

```sh
npm install
BILT_MEMBER_ENABLED=1 npm start
```

Open [Bilt Pulse](http://localhost:45454). The **Local demo** models 11th Street Cafe at 327 W 11th St. Search the menu and choose an item or priced variant to discount. Select **Customer** from the top navigation or use **Open customer view** to keep both views open for the demo. On phones, **View map** jumps to the map. The customer starts at a simulated location at Bilt HQ, 837 Washington Street. Launch the offer, reserve it and complete the demo checkout. Choose **Buy again** while the offer is live, in range, and has stock. Each purchase has its own receipt. [Bilt HQ announcement](https://esd.ny.gov/esd-media-center/press-releases/governor-hochul-announces-fintech-leader-bilt-expand-new-manhattan)

The demo menu and prices are a snapshot of the café’s public ordering page. Optional add-ons are outside the demo checkout. Inventory and cost assumptions are simulated. The café workspace uses `data/11th-street-cafe.sqlite` by default. [Official café site](https://www.11thstcafe.com/) · [Online menu](https://www.11thstcafe.com/store/20529)

Use the sidebar to switch between **11th Street Cafe**, **Kobrick Coffee Co.**, **Catch NYC**, and **Customer**. Each merchant has its own offers and analytics. Customer opens the selected merchant’s nearby offers and keeps the browser’s checkout history across merchants.

Kobrick Coffee Co. is at 24 Ninth Avenue, near Chelsea Market. Its demo menu samples six items from the café’s online ordering menu. Catch NYC’s demo menu samples three items from its published dinner menu. [Kobrick café](https://www.kobricks.com/Cafe.aspx) · [Kobrick ordering menu](https://order.online/en-US/store/28106611) · [Catch NYC address and menu](https://www.catchrestaurants.com/location/catch-nyc/)

The merchant dashboard shows the café’s GPS coordinates and a link to its map listing. Offer discovery uses the same location from `lib/merchant-locations.mjs`. [11th Street Cafe on Google Maps](https://maps.app.goo.gl/3JCMQdJPCcDHvhZv8)

**Nearby customers** counts simulated GPS locations within the selected offer radius using their distance from the café. Expand **View simulated GPS locations** to see each demo customer’s latitude, longitude, and distance. The demo places those points on mapped streets inside the Manhattan shoreline. [NYC Planning borough boundaries](https://data.cityofnewyork.us/City-Government/Borough-Boundaries/gthc-hcne/data)

**Offer analytics** summarizes live offers, active reservations, completed checkouts, and order subtotals across the workspace. Top items are ranked by completed checkouts. Demo sales are simulated, and staging totals are limited to verified test checkouts.

After checkout, **Transactions** shows the recent completed Pulse orders for that browser session. Each entry lists the item, merchant, amount and checkout mode. New orders include the time Pulse recorded completion.

Use **New offer** while another offer is live. **Active offers** lists the current launches with their prices, remaining quantities, and radii. Choose **Manage** on a launch to edit, relaunch, end, or delete it. The customer’s **Live offers** list shows all active launches from the selected merchant, including offers outside the discovery radius. Customers can reserve eligible nearby offers and hold one reservation at a time per merchant workspace. Offers for the same item share inventory. Existing reservations keep their original terms, and completed orders remain in Transactions.

Choose **Reset demo** in the sidebar from any demo view. After confirmation, Pulse clears local offers, reservations, and transactions for every merchant and restores sample inventory and default discovery.

**Use my location** uses foreground browser geolocation. The simulated shop is in New York City. A fresh, sufficiently accurate fix must be within both the merchant and customer radii. The server holds only the latest location in memory and clears it after five minutes or when discovery is turned off. The demo completion simulates checkout without any payment.

The hackathon app runs on localhost using Node, SQLite, and the frontend in `public/`. SQLite persists offers, reservations, and checkout idempotency keys. Bilt tokens stay in the server session. To run an offline rehearsal, use `npm start`. To use a fresh inventory batch, run `PULSE_DB_PATH=data/rehearsal-2.sqlite npm start`.

### Map prototype

Both views include David’s interactive neighborhood map. The merchant map shows simulated customer dots within the offer radius, plus traffic and walk-time layers. The customer map shows in-range merchant pins from the Chelsea Market directory and groups merchants that share a pin. It can draw a walking route from the simulated Bilt HQ location.

Run `npm run dev` to open the standalone React and Three.js prototype at http://localhost:5173. `npm run build` outputs the prototype and the shared map to `web/dist/`. `npm start` builds the map before serving the integrated app.

The map uses building and street tiles from the DAO city model (`npm run import:city`) and NYC DOT pedestrian demand and hourly counter data (`node scripts/import-foot-traffic.mjs`). Both write to `web/src/data/city/`.

### Working with collaborators

Create a feature branch for each change and merge through a pull request.

Each collaborator signs in with their own Bilt account on their own localhost instance. Keep credentials in your local `.env` and commit only the blank `.env.example` template. Keep local databases, private keys, logs and real account exports out of commits, issues and screenshots. Review changes to dependencies and server code before running a collaborator’s branch with live credentials.

## Bilt staging

### Chelsea Market merchant API

`GET /api/merchants/chelsea-market` is a same-origin JSON endpoint for the frontend. Run Pulse with `BILT_MEMBER_ENABLED=1` and connect Bilt in the same browser to load the live directory. The server caches successful searches for five minutes per signed-in session. [Bilt Member MCP docs](https://mcp.bilt.com/docs)

- `area` contains the map center and the 800-meter radius. `biltStatus` is `ok`, `partial`, `no_matches`, `unavailable`, `disabled`, or `connect_bilt`. `checkedAt` is an ISO timestamp after an attempt and is otherwise null.
- `merchants` contains up to 150 live listings plus local fallback entries. Pulse searches seven points around Chelsea Market, with separate searches for cafés, coffee shops, bakeries, and dessert shops. Each listing has an `id`, `name`, `address`, `distanceMeters`, `source`, and a `location` with `lat`, `lng`, and `source`. Bilt listings include `biltMerchantId` and fields such as category, cuisine, rating, price range, description, and dining partner status where available.
- `coverage.liveListings` is the number of Bilt listings in the response. `coverage` also reports completed and planned geography and query counts, `listingLimit`, `moreAvailable`, and `rateLimited`. Pulse reuses one authorized MCP connection for each scan, runs searches in batches of three, and returns available results if Bilt rate limits a later batch.
- A listing’s `source` can be `bilt_mcp` or `public`. A map pin’s `location.source` can be `bilt_mcp`, `nyc_geosearch`, `public_map`, or `market_building`. The live Bilt responses supplied addresses without GPS coordinates, so the server resolves public Manhattan addresses with NYC Planning GeoSearch and checks the resulting pins against the radius. Market building pins are approximate. [NYC Planning GeoSearch docs](https://geosearch.planninglabs.nyc/docs/)
- The endpoint provides merchant discovery data. Priced menus and checkout inventory continue to come from the existing workspace catalog.

### Five-mile Bilt HQ merchant API

Use `GET /api/merchants/bilt-hq` after connecting Bilt. It has the same response shape as the Chelsea Market endpoint and centers the search on 837 Washington Street. Every returned merchant pin is within a five-mile straight-line radius (8,046.72 meters). This directory has its own five-minute cache for each signed-in session. [Bilt HQ announcement](https://newsroom.biltrewards.com/bilt-announces-new-headquarters-in-new-york-citys-meatpacking-district)

Pulse runs 28 searches from 19 points around the circle, including searches across the Hudson. It deduplicates Bilt merchant IDs and sorts the results by distance from HQ. `coverage.liveListings` reports the returned Bilt count, `coverage.unresolvedLocations` counts candidates that could not be pinned, and `coverage.moreAvailable` indicates that a Bilt result page or the directory limit may have left out additional listings. Bilt's ranked search pages set the practical coverage limit.

The wider search uses coordinates supplied by Bilt where available. Manhattan addresses can use NYC GeoSearch. The U.S. Census Geocoder provides estimated street locations for matched New York and New Jersey addresses, marked `location.source: "us_census_geocoder"`. [U.S. Census Geocoding Services](https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html)

### Verify Member MCP on its own

Run `BILT_MEMBER_ENABLED=1 npm start` and open [Customer](http://localhost:45454/?view=customer). Click **Connect Bilt** and sign in on Bilt’s site. Pulse automatically loads your Bilt Points balance and dining benefits from Member MCP. **Refresh points** reloads the balance. Pulse highlights benefit text that names the selected merchant. Reserve the offer and click **Complete demo checkout** to see the simulated order on the merchant dashboard.

If you have a Bilt Card, the total credit limit loads automatically alongside your points. It is displayed in whole dollars in your signed-in customer view and clears when you disconnect.

The map loads the Chelsea Market merchant directory after sign-in. Demo workspaces use published menus, and the merchant dashboard shows each workspace’s GPS source.

### Verify Checkout and run the integrated flow

1. Copy `.env.example` to `.env` and enter the sponsor staging credential. Run `npm run check:checkout` to check token issuance and session-read access independently of the catalog. The command uses a fresh order ID for its read and creates no checkout session.
2. Switch to `PULSE_MODE=staging` and fill in the confirmed merchant, item, coordinates and price. Set a private merchant workspace access code.
3. Launch the supported item. The customer uses location discovery, reserves the offer, and connects their own Bilt account. Once member offers load, the customer can open hosted guest checkout. The member connection uses the exact localhost OAuth callback, PKCE and the documented read-only `get_offers` tool.
4. Use a Bilt staging test card from the official quick start and dummy contact details on the hosted page, such as `Demo Customer` and `pulse-demo@example.com`. Pulse sends a generated test customer ID or the sponsor’s configured dummy ID. On return, the app checks the hosted session server-side. The merchant can also check pending sessions from the dashboard. Completion counts update when Bilt reports a completed session with a payment reference and matching offer amount. The browser return is a prompt to check status.

The Bilt track calls for live Member MCP and Bilt Checkout. Use the sponsor’s single supported staging merchant and item for the end-to-end guest checkout. The local dummy checkout is a rehearsal path for the same launch, discovery, reservation, and receipt flow.

[Checkout SDK docs](https://developers.bilt.com/docs/#checkout-sdk/description/quick-start) · [Member MCP docs](https://mcp.bilt.com/docs)

## Status

- **Local** — merchant approval, dual-radius discovery, purchase reservations, simulated checkout and merchant feedback.
- **Live Bilt** — Member sign-in and the read-only offers call were verified with an authorized Bilt account. The guide credential returned HTTP 401 `unauthorized_client` from the documented staging token endpoint with both supported client-secret formats. Ask Bilt to confirm that the hackathon client is registered in the staging realm and enabled for hosted checkout, and to provide the supported merchant and SKU.
- **Peri** — consultation is pending. Include the real business name, the person’s name and role, supporting evidence, and the workflow the consultation validated.

## Tests

```sh
npm test
```

Tests cover proximity, discount constraints, reservation expiry, inventory contention, idempotency, and the documented staging request and status contract using a fixture. The local journey was also checked in Chrome with separate desktop merchant and mobile customer sessions.
