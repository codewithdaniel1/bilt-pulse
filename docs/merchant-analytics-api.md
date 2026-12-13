# Merchant analytics API

Backend for the merchant analytics screen. All routes need a merchant session (the dashboard grants it in the local demo). Add `?merchant=<id>` to target a workspace (`11th-street-cafe`, `catch-nyc`). Money is in cents. Times are New York time.

POST requests need `Content-Type: application/json` and must come from the Pulse origin, like every other Pulse POST.

## GET /api/merchant/analytics

Query: `radius` (optional) is 0.1 to 2 miles. It limits which competitors count in price comparisons. Defaults to the radius of the last area search, or 1.5.

Response:

| Field | Meaning |
|---|---|
| `location` | `{ lat, lng, address }` of the business, the center for area searches |
| `radiusMiles` | Radius used for comparisons |
| `analytics.simulated` | `true` when the order history is the demo data |
| `analytics.totals` | `orders`, `itemsSold`, `revenue`, `cogs`, `fees`, `profit`, `marginPct`, `avgTicket`, `avgProfitPerOrder`, `itemsPerOrder`, `recentRevenue`/`previousRevenue` and `recentProfit`/`previousProfit` (last 7 days vs the 7 before), `weekRevenueChangePct`, `weekProfitChangePct` |
| `analytics.channels[]` | `channel` (`in_store`, `pickup`, `delivery`), `orders`, `revenue`, `fees`, `profit`, `sharePct` |
| `analytics.totals` (costs) | `labor` (staff hours times wage), `overhead` (fixed monthly costs per open day), `netProfit` (= `profit` - `labor` - `overhead`), `netMarginPct`. `profit` is after cost of goods and delivery fees, before labor |
| `analytics.costs` | `overheadPerDay`, `fixed[]` (`name`, `monthly`), `laborByDowHour[7][24]`, `closedDays[]` (`date`, `reason`) |
| `analytics.economics` | `[dayOfWeek][hour]` for one average occurrence: `orders`, `revenue`, `grossProfit`, `labor`, `staff`, `afterLabor` |
| `analytics.period` | `from`, `to`: first and last business day in the window |
| `analytics.daily[]` | `date`, `closed` (reason or null), `orders`, `revenue`, `profit`, `labor`, `overhead`, `netProfit`. 61 dates: the first and last are partial days |
| `analytics.heatmap` | `[dayOfWeek 0=Sun][hour 0-23]` average orders per hour |
| `analytics.hourly` | `{ weekday[24], weekend[24] }` average orders per hour |
| `analytics.slowWindows[]` | `id` (like `mon-7`), `label` (`Mondays 7am to 9am`), `dayType`, `days` (one day of week), `start`, `end` (hours, end exclusive), `avgOrders`, `typicalOrders` (same hours on comparable days), `gapPct`, `missedOrdersPerWeek`, `missedRevenuePerWeek`, `missedProfitPerWeek`, `laborCost` and `grossProfit` for one occurrence, `coversLabor`, `isNow`. Sorted by missed profit |
| `analytics.items[]` | `sku`, `name`, `category`, `price`, `cost`, `unitProfit`, `marginPct`, `maxSafeDiscount`, `units`, `revenue`, `profit`, `revenueSharePct`, `trendPct`, `unitsPerDayByHour` (weekday/weekend), `unitsByDowHour[7][24]`, `competitor` |
| `analytics.items[].competitor` | `null`, or `median`, `min`, `max`, `count`, `gapPct` (your price vs median), `cheaperThanYou`, `prices[]` with `competitor`, `item`, `price`, `url`, `distanceMeters`, `fetchedAt` |
| `pulse` | Existing Pulse offer totals: `reserved`, `completed`, `sales`, `items` |
| `competitors[]` | `id`, `name`, `url`, `menuUrl`, `address`, `lat`, `lng`, `distanceMeters`, `rating`, `source` (`string_places` or `manual`), `status` (`new`, `ok`, `empty`, `error`), `error`, `fetchedAt`, `items` |
| `matches[]` | `sku`, `status` (`suggested`, `confirmed`), `score`, `competitorItemId`, `item`, `price`, `competitor` |
| `competitorsSimulated` | `true` while the invented demo competitors are in use |
| `stringReady`, `modelReady`, `model` | Whether the keys are set |

A slow window is a run of open hours on one day of the week where average orders fall below 65% of the same hours on comparable days: the other weekdays for Monday to Friday, the other weekend day for Saturday and Sunday. Comparing the same hours keeps the normal evening taper from counting as slow.

## POST /api/merchant/competitors/discover

Body: `{ "radius": 0.5, "lat": 40.7358, "lng": -74.0076, "query": "coffee shops", "fetchMenus": true }`. All optional. `lat`/`lng` is the business GPS fix and becomes the search center; without it the workspace location is used. `radius` is the range the owner picks, 0.1 to 2 miles. `query` defaults to `coffee shops` for the café and `restaurants` for Catch NYC; the server adds `near <business address>`.

Clears the simulated demo competitors, searches String places, places each result with its coordinates (or NYC GeoSearch from its address), keeps the 8 closest inside the radius that have their own website, replaces the previous search results, then fetches their menus through String. Manually added competitors stay. Limited to once a minute.

Response: `{ radiusMiles, discovery: { found, kept, skipped: { outsideRadius, noLocation, noWebsite, self } }, competitors, matches }`.

## GET /api/merchant/scrape-list

What to scrape: `{ center, radiusMiles, rowFormat, items[] }`. Each item has `sku`, `name`, `price` (cents, from the menu file) and `search` (the term to scrape). Built from the menu file, so it always matches the repo menu. `node scripts/scrape-list.mjs` prints the same list without the server. `docs/scrape-list.json` is a copy.

## POST /api/merchant/competitors/import

Body: `{ "records": [ ...rows ] }`, up to 2000 rows and 60 stores, 1 MB. Two row shapes are accepted as String returns them:

DoorDash style (`test/fixtures/doordash-chelsea-cafe-prices.json`):

```json
{ "business_name": "Westville", "business_address": "88 7th Ave, New York, NY 10011, USA", "business_url": "https://www.doordash.com/store/531594/",
  "item": "Espresso", "menu_item_name": "Espresso", "size": null, "price": 4, "bilt_dining_partner": true, "run_date": "2026-12-13", "dd_store_id": "531594" }
```

Grubhub style (`test/fixtures/grubhub-tribeca-muffins.json`):

```json
{ "store_name": "Dunkin'", "store_id": "1095596", "store_address": "100 Chambers St, New York, NY 10007",
  "item_name": "Muffins", "price": 3.74, "search": "blueberry muffin", "source": "grubhub" }
```

`price` is in dollars. `item` or `search` is the scrape-list item the row answers (by search term or by our item name). The source comes from `source` or the `business_url` host. `size`, `bilt_dining_partner` and `run_date` are kept. Descriptions and other fields are ignored and not stored. Leading menu numbers (`1. Muffin`), venue names before the street number and suite numbers are cleaned up.

**Business data and competitor data stay separate.** The import only writes the competitor tables (`competitors`, `competitor_items`, `item_matches`). Order, staffing and cost tables are never touched, and the analytics response keeps them apart: business numbers under `analytics.totals`, `daily`, `slowWindows` and the item sales fields, competitor prices only under `analytics.items[].competitor`.

Each store is placed with NYC GeoSearch from its address, and its distance from the business is stored. Importing the same store again replaces its items. Simulated competitors are removed.

Matching each row to the requested item:
- **Skipped:** same word, different product: English muffins (`with butter`, `with jelly`), scallion pancakes, Peking-style sides (`Side of ...`), catering boxes, packs, trays and dozens.
- **Confirmed:** the name holds every word of the request, no protein changes the dish, and the price is between 0.5 and 1.6 times ours.
- **Suggested** for the owner to confirm: anything else that shares the main noun, for example `Grilled Chicken Caesar Salad` for a Caesar salad, a plain `Muffin` for a blueberry muffin, or `Chocolate Chip Cookies` at $12 against our $6.50.

Response: `{ import: { rows, stores, placed, confirmed, suggested, skipped: { invalid, notComparable, noLocation } }, competitors, matches }`.

## POST /api/merchant/competitors/refresh

Body: `{}`. Fetches every competitor's page through String. If the page lists fewer than 3 prices, follows up to 2 menu links on the same site. Only item names and prices are stored. Exact name matches are confirmed automatically; close ones are `suggested`. Limited to once every 30 seconds.

## POST /api/merchant/competitors/add, /remove, /match

- `add`: `{ "name": "Cafe", "url": "https://cafe.example/menu" }`. Public https pages only.
- `remove`: `{ "id": 3 }`
- `match`: `{ "sku": "latte", "competitorItemId": 12, "status": "confirmed" | "rejected" }`. Only confirmed matches count in comparisons.

## POST /api/merchant/insights

Body: `{ "radius": 0.5 }` (optional). Returns `{ source: "model" | "none" | "error", model, note, generatedAt, facts, recommendations[] }`.

Each recommendation: `window` (`id`, `label`, `dayType`, `days`, `start`, `end`, `gapPct`, `isNow`), `sku`, `name`, `discount`, `price`, `original`, `contribution`, `minimumContribution`, `usualUnitsPerWeek`, `discountCostPerWeek`, `extraUnitsToBreakEvenPerWeek`, `competitorMedian`, `competitorCount`, `priceVsCompetitorMedianPct`, `headline`, `reason`.

Each launch suggestion includes `minutes`, `radius` in miles, and `quantity`. Pulse checks them against the slow window, supported offer radii, and remaining stock. **Review offer** opens an editable draft in the merchant dashboard. The merchant decides whether to launch immediately or save a weekly schedule.

With a connected Bilt session, `facts.biltNeighborhood` adds aggregate counts of nearby Bilt MCP restaurant listings and observed dining bonuses in each supported offer radius. Pulse shares those aggregates with the model. Bilt tokens, account balances, credit limits, and raw MCP responses stay out of the model request.

The model receives the facts in two separate sections: `business` (period, average ticket, net margin, slow windows with staff cost against gross profit, items with sales and safe discount limits) and `competitors` (per sku: number of shops, median, min, max, our price against the median, Bilt partner shops). Each slow window carries `topItems`: the items with real demand at those hours (what they sell in the window now, and what they usually sell at the same hours on comparable days). It only chooses windows, items and discounts from those facts and writes `headline` and `reason`.

Discounts come only from the model. Without a model key the response has `source: "none"` and no recommendations; if the model call fails it has `source: "error"`. The response always includes `facts`, the business and competitor sections the model analyzes, so the screen can show the analysis either way. A suggestion for an item that sells less than once a week in the window is dropped. It never receives competitor names or page text. Every pick is checked against the item's safe discount and minimum contribution. Results are cached for 10 minutes while the data is unchanged.

`extraUnitsToBreakEvenPerWeek`: the discount costs `discountCostPerWeek` on the units you already sell in that window; this many extra discounted sales a week cover it.

To launch a suggestion, open `/?view=merchant&sku=<sku>&discount=<discount>` (with `&merchant=<id>` if needed). The dashboard fills the offer form; the merchant still approves it.

## GET /api/merchant/transactions

The transaction record. Query: `date=YYYY-MM-DD` for one business day; without it, the whole record. Response: `{ merchant, count, transactions[] }`. Each transaction:

```json
{ "transaction_id": "20261018-0174", "timestamp_utc": "2026-10-18T16:58:45.496Z", "local_date": "2026-10-18", "local_time": "12:58",
  "day_of_week": "Sun", "channel": "pickup", "payment_method": "card", "bilt_member": true,
  "items": [ { "sku": "...", "name": "ICED Americano - 16oz", "category": "Iced Espresso Drinks", "quantity": 1, "unit_price": 6, "unit_cost": 2.4, "line_total": 6 } ],
  "subtotal": 6, "tax": 0.53, "tip": 0, "total": 6.53, "delivery_commission": 0, "source": "simulated" }
```

Money here is in dollars, like a POS export. `channel` is `in_store`, `pickup` or `delivery`; `payment_method` is `card`, `mobile_wallet`, `cash` or `gift_card`. Revenue in the analytics is the subtotal: tax is collected for the state and tips go to staff, so neither counts as revenue. `analytics.totals` reports them separately as `taxCollected` and `tips`, with `biltMemberOrders`, and `analytics.payments[]` breaks orders down by payment method.

## GET /api/merchant/orders.csv

The same record as CSV, one row per line item: `transaction_id, local_date, local_time, day_of_week, timestamp_utc, channel, payment_method, bilt_member, sku, item, category, quantity, unit_price, unit_cost, line_total, ticket_subtotal, ticket_tax, ticket_tip, ticket_total, delivery_commission`. Also `node scripts/export-orders.mjs data/11th-street-cafe.sqlite.insights.sqlite [csv|json] > transactions.csv`.

## Simulated data

In demo mode each workspace gets a fixed two-month transaction record, **Oct 14 to Dec 12, 2026**, built from the workspace menu file and identical on every run. The analytics window ends at the last transaction, so the full record stays in view after Dec 12. `docs/sample-data/11th-street-cafe-transactions.json` and `.csv` are a sample generated from the cafe's public menu; the server generates its own from `lib/11th-street-menu.json` on first start.

Each transaction has a receipt number (`20261014-0001`, counting up through the day), a timestamp, channel, payment method (at the counter: 62% card, 24% phone wallet, 10% cash, 4% gift card; app orders pay by card), Bilt member flag (about 14%), line items, subtotal, NYC sales tax (8.875%), tip (about 60% of counter card and phone payments, 10% to 25%) and total.

**11th Street Cafe**: hours follow the cafe's public listings, weekdays 7am to 3pm and weekends 7:30am to 5pm. About 230 orders and $2,900 a day, average order about $12.40. Each menu section gets a share of sales (espresso drinks most, then brewed coffee, pastries, breakfast), split across the products in it, with staples like the latte, cappuccino, croissants and bagels selling three times more. Size variants (`Latte - 8oz`, `- 12oz`, `- 16oz`) split their product's sales, with the middle size selling most. Breakfast items sell more in the morning, lunch items and iced drinks from 11am, and pastries in the afternoon. Merch, whole beans and catering boxes are not sold. Three slow stretches are built in: **Mondays 7am to 9am** (about 30% of a normal morning), **Thursdays 1pm to 3pm** and **Saturdays 3pm to 5pm** (about 40%). On top of that: day-to-day noise of about 7%, rain days with fewer walk-ins, a slow upward trend, closed on Thanksgiving (Nov 26), a quieter Black Friday. Tickets have 1 to 3 items; 72% in store, 20% pickup, 8% delivery with a 20% commission.

Costs: 3 to 4 staff on shift at $25 an hour (stored per weekday and hour in `staffing`), $16,050 a month in fixed costs (`fixed_costs`), and item cost from the workspace menu (40% of price in the demo). Net margin comes out around 13%. Monday 7am to 9am keeps 4 staff on, so its sales do not cover its labor.

**Competitors**: five invented shops (`*.example` URLs, `source: "simulated"`) 0.15 to 0.9 miles away, with coffee and pastries a little cheaper. The first scrape import, area search or manual add replaces them.

**Catch NYC** keeps a dinner profile. Staging has no simulated data.
