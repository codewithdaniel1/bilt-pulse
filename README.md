# Bilt Pulse

A hackathon MVP for helping a merchant fill a quiet stretch or sell extra inventory. One merchant publishes one time-limited offer. A nearby customer opts in, reserves an item and checks out in the same journey. The merchant sees the reservation and completion counts.

## Run locally

Use Node.js 24 or newer.

```sh
npm install
BILT_MEMBER_ENABLED=1 npm start
```

Open [Bilt Pulse](http://localhost:45454). The **Local demo** models 11th Street Cafe at 327 W 11th St. Search the menu and choose an item or priced variant to discount. Select **Nearby offers** from the top navigation. On phones, **View map** opens the map. The demo starts the customer at Bilt HQ, 837 Washington Street. Launch an offer, reserve it, then select **Place order**. Reserve the same offer again while it is live, in range, and has stock. Each purchase has its own receipt in **Activity**. [Bilt HQ announcement](https://esd.ny.gov/esd-media-center/press-releases/governor-hochul-announces-fintech-leader-bilt-expand-new-manhattan)

The demo menu and prices are a snapshot of the café’s public ordering page. Optional add-ons are outside the demo checkout. Inventory and cost assumptions are simulated. The café workspace uses `data/11th-street-cafe.sqlite` by default. [Official café site](https://www.11thstcafe.com/) · [Online menu](https://www.11thstcafe.com/store/20529)

Use **My shop** and the shop selector to switch between **11th Street Cafe**, **Kobrick Coffee Co.**, and **Catch NYC**. Each merchant has its own offers and analytics. **Nearby offers** shows their active launches, and **Activity** keeps the browser’s checkout history across merchants.

Kobrick Coffee Co. is at 24 Ninth Avenue, near Chelsea Market. Its demo menu samples six items from the café’s online ordering menu. Catch NYC’s demo menu samples three items from its published dinner menu. [Kobrick café](https://www.kobricks.com/Cafe.aspx) · [Kobrick ordering menu](https://order.online/en-US/store/28106611) · [Catch NYC address and menu](https://www.catchrestaurants.com/location/catch-nyc/)

The merchant dashboard maps the café and includes a link to its listing. Offer discovery uses the same location from `lib/merchant-locations.mjs`. [11th Street Cafe on Google Maps](https://maps.app.goo.gl/3JCMQdJPCcDHvhZv8)

**Nearby customers** counts simulated GPS locations within the selected offer radius using their distance from the café. The demo places those points on mapped streets inside the Manhattan shoreline. [NYC Planning borough boundaries](https://data.cityofnewyork.us/City-Government/Borough-Boundaries/gthc-hcne/data)

**Offer analytics** summarizes live offers, active reservations, completed checkouts, and order subtotals across the workspace. Top items are ranked by completed checkouts. Demo sales are simulated, and staging totals are limited to verified test checkouts.

After checkout, the customer’s **Transactions** tab shows recent Pulse orders for that browser session. Receipts include the item, merchant, amount and completion time. Demo receipts also show the test cardholder name and masked card.

Use **Start another discount** while an offer is live. **All launches** lists the shop’s offers and lets the merchant edit, relaunch, or delete individual offers. Use **End now** to stop a running discount. The customer’s offer panel lists all active launches for that shop and marks offers outside the customer’s discovery radius. Customers can reserve eligible nearby offers and hold one reservation at a time per merchant workspace. Offers for the same item share inventory. Existing reservations keep their original terms, and completed orders remain in Transactions.

Choose **Reset demo** in the header from either demo view. After confirmation, Pulse clears local offers, reservations, and transactions for every merchant and restores sample inventory and default discovery.

In staging, select **Use my location** from the customer view to share a foreground browser location. A fresh, sufficiently accurate fix must be within both the merchant and customer radii. The server holds only the latest location in memory and clears it after five minutes or when discovery is turned off. The demo completion simulates checkout without any payment.

The hackathon app runs on localhost using Node, SQLite, and the frontend in `public/`. SQLite persists offers, reservations, and checkout idempotency keys. Bilt tokens stay in the server session. To run an offline rehearsal, use `npm start`. To use a fresh inventory batch, run `PULSE_DB_PATH=data/rehearsal-2.sqlite npm start`.

### Map prototype

Both views include David’s interactive neighborhood map. The merchant map shows simulated customer markers within the offer radius, plus traffic and walk-time layers. The customer map can switch between the 1.5-mile and five-mile Bilt HQ directories. It shows searchable Bilt merchant pins and live restaurant bonuses. The base map has detailed tiles for the local area.

Drag the customer map circle or use the distance slider to filter Bilt pins and set the customer’s offer discovery distance. On the merchant map, drag the circle or choose a preset while drafting or editing an offer. The radius settles on ¼, ½, or 1 mile and updates the offer form.

Run `npm run dev` to open the standalone React and Three.js prototype at http://localhost:5173. `npm run build` compiles the frontend to `public/`. `npm start` builds it before serving the integrated app.

The map uses building and street tiles from the DAO city model (`npm run import:city`) and NYC DOT pedestrian demand and hourly counter data (`node scripts/import-foot-traffic.mjs`). Both write to `web/src/data/city/`.

### Working with collaborators

The integrated MVP lives on `main`.

Each collaborator signs in with their own Bilt account on their own localhost instance. Keep credentials in your local `.env` and commit only the blank `.env.example` template. Keep local databases, private keys, logs and real account exports out of commits, issues and screenshots. Review changes to dependencies and server code before running a collaborator’s branch with live credentials.

## Merchant analytics

Open **Sales & insights** from the merchant dashboard to compare daily revenue, profit and order counts. The hourly demand chart, top items, sales channels and competitor comparisons use the selected shop’s POS data. **Transactions** shows its POS history alongside Pulse checkout totals. See [docs/merchant-analytics-api.md](docs/merchant-analytics-api.md) for every route and field.

In **AI offer advisor**, connect Bilt to include nearby restaurant and dining-bonus data, then select **Get offer suggestions**. Choose **Review offer** to open an editable launch draft with the recommended item, discount, time window, radius and quantity.

- **Order data.** The local demo seeds a fixed two-month transaction record (Oct 14 to Dec 12, 2026) per workspace into `<database>.insights.sqlite`: receipt number, time, channel, payment method, Bilt member flag, line items, tax, tip and total. It is a coffee shop with labor and fixed costs, so it reports net profit, and it has slow stretches on Mondays 7am to 9am, Thursdays 1pm to 3pm and Saturdays 3pm to 5pm. Responses flag it with `simulated: true`. Until a real area search runs, five invented competitors stand in (`competitorsSimulated: true`). Read it with `GET /api/merchant/transactions` or export it with `GET /api/merchant/orders.csv`.
- **Area competitors.** `POST /api/merchant/competitors/discover` searches String places around the business, keeps businesses with their own website inside the radius the owner picks (0.1 to 2 miles), centered on the business GPS fix when the request sends `lat` and `lng`, and fetches their menus through String. Only item names and prices are stored.
- **Scraped prices.** `GET /api/merchant/scrape-list` gives the items and search terms to scrape. `POST /api/merchant/competitors/import` takes the scraped rows as JSON.
- **Suggestions.** `POST /api/merchant/insights` sends computed numbers and your own menu names to the model, which picks up to three offers and explains them. Competitor names and page text never reach the model. Every pick is checked against the item's maximum discount and minimum contribution, and comes with the weekly break-even.
- **Keys.** Set `STRING_API_KEY` and the `LLM_*` values in `.env` (see `.env.example`). Discounts are only suggested by the model; without a model key the insights route returns the analyzed facts and no discounts.

## Bilt staging

### Merchant directory API

The customer map uses `GET /api/merchants/bilt-hq-local` for 1.5 miles and `GET /api/merchants/bilt-hq` for five miles. The original 800-meter Chelsea Market directory is available at `GET /api/merchants/chelsea-market`. These endpoints load Bilt listings with a signed-in session. See the [merchant directory API handoff](docs/merchant-directory-api.md) for local setup, a frontend fetch example, response fields, and status handling.

### Verify Member MCP on its own

Run `BILT_MEMBER_ENABLED=1 npm start` and open [Customer](http://localhost:45454/?view=customer). Click **Connect Bilt** and sign in on Bilt’s site. Pulse automatically loads your Bilt Points balance and dining benefits from Member MCP. Use **Settings → Refresh** to reload the balance and credit limit. Pulse highlights benefit text that names the selected merchant. Reserve the offer and click **Place order** to see the simulated order on the merchant dashboard.

If you have a Bilt Card, the total credit limit loads automatically alongside your points. It is displayed in whole dollars in your signed-in customer view and clears when you disconnect.

The customer map loads the local Bilt HQ merchant directory after sign-in. Demo workspaces use published menus, and the merchant dashboard shows each workspace’s GPS source.

### Verify Checkout and run the integrated flow

1. Copy `.env.example` to `.env` and enter the sponsor staging credential. Run `npm run check:checkout` to check token issuance and session-read access independently of the catalog. The command uses a fresh order ID for its read and creates no checkout session.
2. Switch to `PULSE_MODE=staging` and fill in the confirmed merchant, item, coordinates and price. Set a private merchant workspace access code.
3. Launch the supported item. The customer uses location discovery, reserves the offer, and connects their own Bilt account. Once member offers load, the customer can open hosted guest checkout. The member connection uses the exact localhost OAuth callback, PKCE and the documented read-only `get_offers` tool.
4. On Bilt’s hosted staging page, enter the Mastercard ending in `1111` from the official quick start with the dummy name `John Smith` and test ZIP code `10011`. Use a dummy email such as `pulse-demo@example.com` if prompted. Pulse sends a generated test customer ID or the sponsor’s configured dummy ID. On return, the app checks the hosted session server-side. The merchant can also check pending sessions from the dashboard. Completion counts update when Bilt reports a completed session with a payment reference and matching offer amount.

The checkout endpoints take only the reservation ID. Local demo checkout automatically uses the fixed John Smith test card. In `GET /api/customer/transactions`, demo receipts include the dummy cardholder name, brand, last four digits and simulated status. The database stores only the last four digits of the fixed demo card.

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

### Frontend

The frontend is React, Vite, Tailwind CSS 4 and Three.js, in `web/`. `npm run build` compiles it into `public/` (`index.html`, `app.js`, `style.css`), the files `server.mjs` serves; the built files are committed so `npm start` works without a build. Run `npm run dev` beside `npm start` for hot reload at http://localhost:5173 (it proxies `/api` to the server).

The map uses building tiles from the DAO city model (`npm run import:city`) and NYC DOT pedestrian demand and hourly counter data (`node scripts/import-foot-traffic.mjs`), both in `web/src/data/city/`. Bilt partner rewards (`diningRewards.multiplier` and bonus terms) come from `/api/merchants/bilt-hq-local` once Bilt is connected. Place photos are openly licensed Wikimedia Commons images, credited in `web/src/data/photo-credits.ts`. The UI typeface is Schibsted Grotesk (OFL), served at `/fonts/geist.woff2` because that is the font path `server.mjs` serves.
