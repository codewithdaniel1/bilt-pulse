<div align="center">

# ◉ Bilt Pulse

**Finalist at the eeg × Bilt Hackathon**

We built Bilt Pulse at the invitation-only eeg × Bilt Hackathon at Bilt’s New York City headquarters. The prototype helps neighborhood shops attract customers during slow hours by using sales data and AI suggestions to create offers that nearby Bilt members can opt into. Nearby Bilt members can discover offers on a 3D map, choose which ones to claim, reserve items, and pay through Bilt Checkout. The prototype uses Bilt’s Member MCP for sign-in and rewards information.

Node 24 · SQLite · React 19 · Three.js · Tailwind 4 · Bilt Member MCP · Bilt Checkout

**[▶ Running demo: bilt-pulse.netlify.app](https://bilt-pulse.netlify.app/?view=customer)**

</div>

## The eeg × Bilt Hackathon

EEG, Peri, and Bilt hosted the weekend hackathon, where teams built prototypes and presented them to judges. [View the event schedule](https://hack.nyueeg.org/schedule/).

We started by speaking with owners of independent neighborhood shops about what made slow hours hard to fill. Those conversations shaped Bilt Pulse around a practical need: helping merchants reach nearby customers with relevant offers they could choose to claim.

We used AI tools to brainstorm and draft the implementation plan. When one suggestion assumed Bilt’s Member MCP supported a capability we hadn’t confirmed, we checked the available tools against the project requirements, removed the assumption, and revised the plan around what we could verify.

## Team

<div align="center">

[<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/team/maksym-dark.png" /><img src="docs/images/team/maksym.png" alt="Maksym Yemelianenko on LinkedIn, Product Manager" width="176" height="162" /></picture>](https://www.linkedin.com/in/maksym-yemelianenko/) [<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/team/david-dark.png" /><img src="docs/images/team/david.png" alt="David Ren on LinkedIn, Front-End Engineer" width="176" height="162" /></picture>](https://www.linkedin.com/in/david-ren-cse/?skipRedirect=true) [<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/team/daniel-dark.png" /><img src="docs/images/team/daniel.png" alt="Daniel Peng on LinkedIn, Back-End Engineer" width="176" height="162" /></picture>](https://www.linkedin.com/in/d-p-/) [<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/team/jonathan-dark.png" /><img src="docs/images/team/jonathan.png" alt="Jonathan Morales on LinkedIn, Software Engineer" width="176" height="162" /></picture>](https://www.linkedin.com/in/moralesjd/)

</div>

## Demo video

### SOTA - NYU EEG Hackathon

https://github.com/user-attachments/assets/2c11b26f-22d8-4215-950c-693b400d84f2

<p align="center">
  <img src="docs/images/merchant.webp" alt="Merchant workspace: shop overview, live discount and the neighborhood map with nearby customers" width="100%" />
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/customer.webp" alt="Customer view: nearby offers list and offer pins on the 3D map" /></td>
    <td width="50%"><img src="docs/images/insights.webp" alt="Sales and insights: KPIs, what drove the change, weekly pace and day-by-day chart" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Customer</b>: nearby offers on a 3D map of the neighborhood</sub></td>
    <td align="center"><sub><b>Merchant</b>: Sales & insights</sub></td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  STRING["<b>String</b><br/>menus, prices and images<br/>merchant onboarding"]
  PULSE(["<b>Bilt Pulse</b><br/>pricing and discounts<br/>nearby offers"])
  BILT["<b>Bilt</b><br/>Member MCP sign-in<br/>Checkout SDK"]
  NETLIFY["<b>Netlify</b><br/>serverless function<br/>CDN"]

  STRING -- "catalog" --> PULSE
  PULSE <-- "members and payments" --> BILT
  NETLIFY -. "hosts" .-> PULSE
```

### System diagram

```mermaid
flowchart LR
  subgraph Browser
    direction TB
    UI["React 19 views<br/>MerchantView · CustomerView · BusinessSetup"]
    MAP["Three.js city map<br/>@react-three/fiber"]
    CACHE["api.ts<br/>per-workspace state cache + polling"]
    LS[("localStorage / sessionStorage<br/>prefs, carts, UI state")]
    UI --> CACHE
    UI --> MAP
    UI <--> LS
  end

  subgraph Server["Node 24 · server.mjs (single process)"]
    direction TB
    HTTP["HTTP router<br/>/api/* + static public/"]
    SESS["Sessions (in memory)<br/>HttpOnly pulse_session cookie"]
    WS["Workspaces<br/>one per shop"]
    STORE["lib/pulse.mjs<br/>offers · reservations · checkout"]
    INS["lib/insights.mjs<br/>analytics · slow windows · suggestions"]
    HTTP --> SESS --> WS
    WS --> STORE
    WS --> INS
  end

  subgraph Data["SQLite (node:sqlite)"]
    DB1[("&lt;shop&gt;.sqlite<br/>offers, claims, idempotency")]
    DB2[("&lt;shop&gt;.insights.sqlite<br/>orders, line items, competitors")]
  end

  subgraph External["External services (optional)"]
    BILT["Bilt Member MCP<br/>points · offers · merchants"]
    CHK["Bilt Checkout<br/>hosted sandbox"]
    LLM["LLM<br/>offer suggestions · chat"]
    STR["String<br/>places · menus"]
    GGL["Google Routes / Places"]
    GEO["Census geocoder ·<br/>NYC GeoSearch"]
  end

  CACHE -- "fetch /api" --> HTTP
  STORE --> DB1
  INS --> DB2
  WS -.-> BILT
  STORE -.-> CHK
  INS -.-> LLM
  INS -.-> STR
  HTTP -.-> GGL
  HTTP -.-> GEO
```

**Key decisions**

- **One process, no framework.** `server.mjs` uses `node:http` and `node:sqlite` directly. There's nothing to deploy beyond Node, and it starts in about a second.
- **Each shop is a workspace.** Every shop gets its own SQLite pair (offers and orders), so shops never share state. `?merchant=<id>` selects the workspace on every call.
- **The server owns the rules.** Discount limits, radius checks, inventory, reservation expiry and idempotency are enforced in `lib/pulse.mjs`. The UI only shows them.
- **Built frontend is committed.** `npm run build` writes `public/app.js` and `public/style.css`, so `npm start` works on a fresh clone.
- **Secrets stay on the server.** Bilt tokens live in the server session behind an HttpOnly cookie and never reach the browser.

---

## Contents

- [Architecture](#architecture)
- [Why Pulse](#why-pulse)
- [Quick start](#quick-start)
- [Feature map](#feature-map)
- [System design](#system-design)
- [API reference](#api-reference)
- [Project layout](#project-layout)
- [Configuration](#configuration)
- [Bilt staging and hosted checkout](#bilt-staging-and-hosted-checkout)
- [Design system](#design-system)
- [Testing](#testing)
- [Further docs](#further-docs)
- [Team](#team)
- [Additional videos](#additional-videos)

---

## Why Pulse

A café has the same problem every week: a few slow hours and extra stock that won't last. Pulse turns those hours into revenue.

| For the **merchant**                                              | For the **customer**                           |
| ----------------------------------------------------------------------- | ---------------------------------------------------- |
| See who is within walking distance right now                            | See deals within a short walk, ranked by distance    |
| Launch a discount on items, a category or the whole menu in three steps | Reserve, then check out with Bilt in one flow        |
| Limit reach with a radius you drag on the map                           | Get walking, bike and transit directions to the shop |
| Track sales, profit, slow hours and what drove each change              | Keep receipts and history across shops               |

Every discount is checked against the item's **maximum safe discount** and **minimum contribution**, so a promotion can't sell below cost.

---

## Quick start

```sh
# Node.js 24 or newer
npm install
npm start            # builds the frontend, then serves http://localhost:45454
```

Open **http://localhost:45454**. The app opens in the merchant workspace for **11th Street Cafe** (327 W 11th St). Switch shops with the shop picker. Open the customer view at **`/?view=customer`**. The customer starts at Bilt HQ on West 14th St.

| Command                                      | What it does                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| `npm start`                                | Build `web/` into `public/`, then start `server.mjs` on port 45454       |
| `npm run dev`                              | Vite with hot reload at http://localhost:5173 (proxies `/api` to the server) |
| `npm run build`                            | Build the frontend only                                                        |
| `npm test`                                 | Run the Node test suite                                                        |
| `npm run typecheck`                        | Type-check the frontend                                                        |
| `npm run check:checkout`                   | Check Bilt Checkout credentials without creating a session                     |
| `npm run import:city` / `import:transit` | Rebuild the map's building, street and transit tiles                           |

> [!TIP]
> To get a clean slate at any time, click the **◉ Pulse** logo, then **Reset everything**. This clears offers, orders, saved settings and caches, then reloads.

---

## Feature map

What exists, where a user finds it, and the code behind it.

### Merchant

| Feature                                                                                                                                   | Where in the UI                                    | Code                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------- |
| **Shop overview**: status headline, nearby customers, walk times                                                                    | Merchant sidebar, top                              | `web/src/views/MerchantView.tsx`                                     |
| **Nearby customers card**: count and nearest, typical and farthest walk                                                             | Map, top-left                                      | `web/src/components/CustomerCircle.tsx`                              |
| **Start a discount**: 3-step flow covering what's on sale, how much, when, how long (presets or custom 5–120 min), reach and limit | **Start a discount**                         | `MerchantView.tsx` (`Wizard`), `lib/pulse.mjs`                   |
| **Suggested settings**, highlighted in gold                                                                                         | **Use recommended settings** inside the flow | `MerchantView.tsx`, `lib/insights.mjs`                             |
| **Live discount cards**: time left, sold, expected buyers, edit, end                                                                | Sidebar, below the headline                        | `MerchantView.tsx` (`LiveCard`)                                    |
| **Radius on the map**: drag the circle to set reach                                                                                 | Map                                                | `web/src/components/map/CityMap.tsx`                                 |
| **Incoming orders and pickup tracking**: who is on the way and their ETA                                                            | **Incoming orders**                          | `web/src/components/IncomingOrders.tsx`, `web/src/lib/approach.ts` |
| **Order alerts**: browser notifications for new orders                                                                              | **Turn on order alerts**                     | `web/src/lib/notify.ts`                                              |
| **Transactions**: collapsible, grouped by day with totals, filters (All, Pulse, Members), receipt details                           | Sidebar → **Transactions**                  | `web/src/components/MerchantTransactions.tsx`                        |
| **Weekly discounts**: repeat on chosen days and hours                                                                               | **Repeat weekly** in the flow                | `MerchantView.tsx`                                                   |
| **When your street is busiest**: foot traffic by hour                                                                               | Sidebar                                            | `MerchantView.tsx` (`BusyHours`), `web/src/lib/traffic.ts`       |
| **Menu**: categories and items with photos                                                                                          | Sidebar → **Your menu**                     | `MerchantView.tsx` (`MenuSection`)                                 |
| **Set up a business**: onboard a new shop                                                                                           | Header → **Set up a business**              | `web/src/views/BusinessSetup.tsx`                                    |

### Sales & insights

| Feature                                                                               | Code                                                     |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| KPIs (revenue, net profit, orders, average order, margin), with green and red changes | `web/src/components/MerchantAnalytics.tsx` (`Kpis`)  |
| **What drove the change**: volume vs basket effect and moves by weekday         | `MerchantAnalytics.tsx` (`Drivers`)                  |
| **On pace for this week** projection                                            | `MerchantAnalytics.tsx` (`Pace`)                     |
| **Day by day**: bars or lines vs the comparison period                          | `MerchantAnalytics.tsx` (`Trend`)                    |
| **Orders by hour** heatmap with slow windows outlined                           | `MerchantAnalytics.tsx` (`DemandHeatmap`)            |
| **Menu items**: 3D blocks or table, ranked by revenue, units or profit          | `MerchantAnalytics.tsx`, `analytics/SalesBlocks.tsx` |
| **Where the money goes**: profit waterfall                                      | `MerchantAnalytics.tsx` (`ProfitBreakdown`)          |
| **Sales channels**: in store, pickup, delivery, with fees                       | `MerchantAnalytics.tsx` (`SalesChannels`)            |
| **How far customers walk, and what they'll pay**: walk and price response       | `analytics/Reach.tsx`, `analytics/reach-model.ts`    |
| **Since you joined Pulse**: adoption                                            | `analytics/Adoption.tsx`                               |
| **Insights assistant**: ask questions about the numbers shown                   | `analytics/InsightsChat.tsx`, `lib/groq-chat.mjs`    |
| Competitor discovery and price comparison                                             | `lib/competitors.mjs`, `lib/shop-research.mjs`       |

### Customer

| Feature                                                                         | Where in the UI                         | Code                                                                            |
| ------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------- |
| **Onboarding**: food, walking distance, discount and budget preferences   | First visit                             | `web/src/components/Onboarding.tsx`                                           |
| **Nearby offers** list with filters, sort and search                      | **Offers** tab                    | `web/src/views/CustomerView.tsx`                                              |
| **3D neighborhood map** with offer pins and a radius you can drag         | Right pane                              | `web/src/components/map/CityMap.tsx`                                          |
| **Location**: simulated spots, address search or device GPS               | **Explore nearby** picker         | `web/src/components/LocationControl.tsx`                                      |
| **Cart, reserve and checkout** (demo or hosted Bilt)                      | Offer → **Place order**          | `CustomerView.tsx`, `web/src/lib/neighborhood-checkout.ts`                  |
| **Directions**: walk, bike or transit, plus Google route comparison       | Offer → **Directions**           | `DirectionsButton.tsx`, `GoogleRouteOptions.tsx`, `lib/google-routes.mjs` |
| **"I'm nearby" ping** to the shop                                         | Bell on an active order                 | `ApproachSharing.tsx`                                                         |
| **Activity**: receipts and history                                        | **Activity** tab                  | `CustomerView.tsx`                                                            |
| **Bilt account**: Member MCP sign-in, points, dining benefits, card limit | **Accounts → Sign in with Bilt** | `SidebarAccounts.tsx`, `lib/bilt.mjs`, `lib/member-offers.mjs`            |

### Platform

| Feature                                                                                  | Code                                                           |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **Start over**: the Pulse logo resets the server, storage and caches, then reloads | `web/src/components/ResetMenu.tsx`, `web/src/lib/reset.ts` |
| Crash screen with the same reset                                                         | `web/src/main.tsx`                                           |
| Multiple shop workspaces (11th Street Cafe, Kobrick Coffee Co., Catch NYC)               | `server.mjs`, `lib/merchant-locations.mjs`                 |

---

## System design

### Offer lifecycle

```mermaid
sequenceDiagram
  autonumber
  actor M as Merchant
  participant S as server.mjs
  participant P as lib/pulse.mjs
  actor C as Customer
  participant B as Bilt Checkout

  M->>S: Start a discount (items, %, minutes, radius, limit)
  S->>P: validate (max discount, min contribution, 5–120 min)
  P-->>S: offer live, expires_at
  C->>S: GET /api/state (location, discovery radius)
  S->>P: offers within BOTH merchant and customer radius
  P-->>C: nearby offers
  C->>S: POST /api/claims (reserve)
  S->>P: hold stock, start reservation timer
  alt hosted checkout
    C->>S: POST /api/checkout/open
    S->>B: create session (idempotent order id)
    B-->>C: hosted payment page
    C->>S: /checkout/return → /api/checkout/status
    S->>B: verify session, amount, payment ref
  else local checkout
    C->>S: POST /api/claims/demo-complete
  end
  S->>P: mark completed, record order
  M->>S: poll /api/state + /api/merchant/events
  S-->>M: new order, sold count, transactions
```

### Data model

| Store                                  | Lives in                   | Holds                                                                                | Lifetime                                      |
| -------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------- |
| Offers, reservations, idempotency keys | `<shop>.sqlite`          | Live and past offers, claims, checkout operation IDs                                 | Persistent; cleared by reset                  |
| Orders and analytics                   | `<shop>.insights.sqlite` | 60 days of receipts with line items, channel, payment, tax and tip; competitor menus | Persistent; seeded on first run               |
| Sessions                               | Memory                     | Visitor ID, Bilt tokens, latest location                                             | Cookie lifetime; location expires after 5 min |
| UI preferences                         | Browser storage            | Onboarding choices, open sections, carts                                             | Until **Start over**                    |

### Safety and correctness

- **Price floor.** Each item has a maximum safe discount, and every offer must keep the minimum contribution margin.
- **Two radii must match.** An offer is visible only if the customer is inside the shop's radius *and* the shop is inside the customer's.
- **Inventory contention.** Offers on the same item share stock. A reservation holds its units until it expires or completes.
- **Idempotency.** Checkout operations carry IDs, so retries never double-charge or double-count.
- **Privacy.** Location is kept only in memory and only the latest fix. Competitor research never receives member data, and the LLM sees numbers and menu names only.

### Analytics pipeline

```mermaid
flowchart LR
  O[("orders<br/>60-day window")] --> A["computeAnalytics()<br/>daily series · heatmap · items · channels"]
  A --> W["slow windows<br/>below usual pace"]
  A --> R["recommendationInput()"]
  R --> L{{"LLM picks ≤3 offers"}}
  L --> V["validate vs maxSafeDiscount<br/>+ min contribution"]
  V --> UI["Suggested settings (gold)"]
  A --> UI2["Sales & insights charts"]
```

---

## API reference

All routes are JSON under `/api`. Add `?merchant=<id>` to target a shop's workspace. Full field-level docs are in [`docs/merchant-analytics-api.md`](docs/merchant-analytics-api.md) and [`docs/merchant-directory-api.md`](docs/merchant-directory-api.md).

<details>
<summary><b>State and discovery</b></summary>

| Method | Route                     | Purpose                                             |
| ------ | ------------------------- | --------------------------------------------------- |
| GET    | `/api/state`            | Workspace snapshot: offers, analytics, mode, access |
| POST   | `/api/discovery`        | Set the customer location                           |
| POST   | `/api/discovery/radius` | Set the customer discovery radius                   |
| POST   | `/api/discovery/stop`   | Turn discovery off                                  |
| GET    | `/api/locations/search` | Address search (NYC GeoSearch)                      |
| POST   | `/api/routes/compare`   | Walk, bike and transit route options                |

</details>

<details>
<summary><b>Reservations and checkout</b></summary>

| Method | Route                                       | Purpose                           |
| ------ | ------------------------------------------- | --------------------------------- |
| POST   | `/api/claims`                             | Reserve an offer                  |
| POST   | `/api/claims/cart`                        | Reserve a cart                    |
| POST   | `/api/claims/nearby`                      | Tell the shop "I'm nearby"        |
| POST   | `/api/claims/demo-complete`               | Complete a local checkout         |
| POST   | `/api/checkout/open`                      | Open hosted Bilt checkout         |
| POST   | `/api/checkout/status`                    | Verify a hosted session on return |
| POST   | `/api/checkout/sample/open` · `/check` | Sandbox carts for sample listings |
| GET    | `/api/customer/transactions`              | Customer receipts                 |

</details>

<details>
<summary><b>Merchant</b></summary>

| Method | Route                           | Purpose                                       |
| ------ | ------------------------------- | --------------------------------------------- |
| POST   | `/api/merchant/access`        | Unlock the workspace (staging access code)    |
| GET    | `/api/merchant/analytics`     | Sales, profit, heatmap, items, channels       |
| GET    | `/api/merchant/transactions`  | Full order log                                |
| GET    | `/api/merchant/orders.csv`    | Order export                                  |
| GET    | `/api/merchant/events`        | New order and approach events                 |
| POST   | `/api/merchant/edit-discount` | Edit a live discount                          |
| POST   | `/api/merchant/reconcile`     | Check pending hosted sessions                 |
| POST   | `/api/merchant/insights`      | LLM offer suggestions                         |
| POST   | `/api/merchant/chat`          | Insights assistant                            |
| GET    | `/api/merchant/scrape-list`   | Items to price-check                          |
| POST   | `/api/merchant/competitors/*` | Discover, import, refresh, add, remove, match |
| POST   | `/api/merchant/reset-demo`    | Reset every workspace                         |
| POST   | `/api/merchants/research`     | Public business research for setup            |

</details>

<details>
<summary><b>Bilt member</b></summary>

| Method | Route                                                                   | Purpose                                         |
| ------ | ----------------------------------------------------------------------- | ----------------------------------------------- |
| POST   | `/api/member/connect` · `/disconnect`                              | Member MCP sign-in                              |
| GET    | `/api/member/points`                                                  | Points balance and card limit                   |
| GET    | `/api/member/offers`                                                  | Dining benefits                                 |
| GET    | `/api/member/restaurant`                                              | Benefits for one merchant                       |
| GET    | `/api/merchants/bilt-hq-local` · `/bilt-hq` · `/chelsea-market` | Bilt merchant directories (1.5 mi, 5 mi, 800 m) |

</details>

---

## Project layout

```text
bilt-pulse/
├── server.mjs                  # HTTP server, routing, sessions, workspaces
├── lib/                        # Server domain logic (plain ESM, no build)
│   ├── pulse.mjs               #   offers, reservations, checkout, rules
│   ├── insights.mjs            #   order seeding, analytics, slow windows
│   ├── bilt.mjs                #   Bilt Member MCP + Checkout clients
│   ├── competitors.mjs         #   String places + menu price extraction
│   ├── llm.mjs · groq-chat.mjs #   suggestions + insights chat
│   ├── google-routes.mjs       #   route comparison
│   └── merchant-*.mjs          #   shop locations and Bilt directories
├── web/src/                    # Frontend (React + Vite + Tailwind 4)
│   ├── App.tsx · main.tsx      #   shell, header, crash screen
│   ├── views/                  #   MerchantView, CustomerView, BusinessSetup
│   ├── components/             #   feature components
│   │   ├── analytics/          #   Sales & insights charts and models
│   │   ├── map/                #   Three.js city map + overview
│   │   └── ui/                 #   design-system primitives
│   └── lib/                    #   api cache, geo, traffic, orders, reset
├── public/                     # Built frontend + static assets (committed)
├── data/                       # SQLite databases (local, gitignored)
├── scripts/                    # City, transit and foot-traffic importers
├── test/                       # node:test suites + fixtures
└── docs/                       # API, design and audit notes
```

---

## Configuration

Copy `.env.example` to `.env`. Every key is optional in the default local mode.

| Variable                                                                       | Purpose                                                                       | Default                          |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------- |
| `PULSE_MODE`                                                                 | `demo` (local shops, simulated data) or `staging` (one Bilt sandbox item) | `demo`                         |
| `PULSE_URL`                                                                  | Public origin                                                                 | `http://localhost:45454`       |
| `PULSE_DB_PATH`                                                              | Main SQLite path                                                              | `data/11th-street-cafe.sqlite` |
| `BILT_MEMBER_ENABLED`                                                        | Live Member MCP sign-in                                                       | `1`                            |
| `BILT_HOSTED_CHECKOUT`                                                       | Send carts to Bilt's hosted sandbox                                           | `0`                            |
| `BILT_CHECKOUT_CLIENT_ID` / `_SECRET` / `_ITEM_SKU`                      | Bilt Checkout staging credentials                                             | none                             |
| `MERCHANT_ACCESS_CODE`, `MERCHANT_NAME`, `MERCHANT_LAT/LNG`, `OFFER_*` | Staging storefront and sandbox item                                           | none                             |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`                               | OpenAI-compatible endpoint for suggestions                                    | Claude via the OpenAI SDK layer  |
| `STRING_API_KEY`                                                             | Competitor discovery and menu fetches                                         | none                             |
| `GOOGLE_MAPS_API_KEY`                                                        | Route comparison and places                                                   | none                             |

Without an LLM key, `/api/merchant/insights` returns the computed facts and suggests no discounts.

---

## Bilt staging and hosted checkout

1. Put the staging credential in `.env` and run `npm run check:checkout`. It checks token issuance and session reads without creating a checkout.
2. **Keep the local shops, but pay through Bilt:** set `BILT_HOSTED_CHECKOUT=1`. **Place order** then opens Bilt's hosted sandbox for every cart.
3. **One-item staging workspace:** set `PULSE_MODE=staging` plus `MERCHANT_ACCESS_CODE` (12+ characters), the storefront name and coordinates, and the sandbox item, SKU and price.
4. On Bilt's hosted page, use only the staging test card from the [Checkout quick start](https://developers.bilt.com/docs/#checkout-sdk/description/quick-start). On return, the server verifies the session, payment reference and amount before it counts the sale.

Member sign-in: **Accounts → Sign in with Bilt** loads points, dining benefits and, for Bilt Card holders, the credit limit. See the [Member MCP docs](https://mcp.bilt.com/docs).

> [!IMPORTANT]
> Keep credentials in `.env` only. Never commit databases, private keys or real account exports.

---

## Design system

Pulse is mostly black and white. Color only appears when it carries meaning.

| Token                                       | Value                                   | Meaning                                                                          |
| ------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------- |
| `ink` → `mist` → `paper`            | `#000` → `#f3f3f3` → `#fff`     | Text, surfaces, structure                                                        |
| `brass` / `brass-deep` / `brass-wash` | `#a07833` / `#694b16` / `#fff7e4` | **Look here**: the highlighted data point, suggestions, live, Pulse orders |
| `gain`                                    | `#2e7d4f`                             | Money in, increases                                                              |
| `loss`                                    | `#c0392b`                             | Money out, decreases                                                             |

Typeface: Schibsted Grotesk. Motion respects `prefers-reduced-motion`. Charts carry text alternatives. Tokens live in `web/src/styles.css`. Full guidance is in [`docs/FRONTEND_STYLE.md`](docs/FRONTEND_STYLE.md).

---

## Testing

```sh
npm test          # 141 tests: proximity, discount rules, expiry, inventory contention,
                  # idempotency, analytics, HTTP contract, Bilt fixtures
npm run typecheck # frontend types
```

Test files cover `pulse`, `insights`, `server-http`, `member-offers`, `bilt-merchant`, `shop-research`, `google-routes` and the merchant directories (`test/`).

---

## Further docs

| Doc                                                        | Covers                            |
| ---------------------------------------------------------- | --------------------------------- |
| [merchant-analytics-api.md](docs/merchant-analytics-api.md) | Every analytics route and field   |
| [merchant-directory-api.md](docs/merchant-directory-api.md) | Bilt merchant directories         |
| [FRONTEND_STYLE.md](docs/FRONTEND_STYLE.md)                 | Visual language and copy rules    |
| [city-overview.md](docs/city-overview.md)                   | The 3D map and city overview data |
| [pickup-approach.md](docs/pickup-approach.md)               | Live pickup tracking              |
| [neighborhood-ordering.md](docs/neighborhood-ordering.md)   | Multi-shop ordering               |
| [google-routing.md](docs/google-routing.md)                 | Route comparisons                 |
| [pulse-motion.md](docs/pulse-motion.md)                     | Logo motion                       |

<sub>Data sources: menus from each shop's public ordering page. Buildings from the DAO city model, pedestrian counts from NYC DOT, land outlines from Natural Earth, photos from Wikimedia Commons (credits in <code>web/src/data/photo-credits.ts</code>). Order history, inventory and costs in local mode are simulated.</sub>

## Additional videos

### Coffee Shop Interview EEG Hackathon

https://github.com/user-attachments/assets/cf9c805f-b23d-4cde-b8d5-5a251f33c1da

### Investor Meeting NYU EEG Hackathon

https://github.com/user-attachments/assets/e8a308be-019a-4191-ab11-5b9cdfad132a
