# Merchant directory API

Use the 1.5-mile Bilt HQ directory for the local customer map and the five-mile Bilt HQ directory for the wider map. All three routes return the same JSON shape.

| Endpoint | Center | Straight-line radius |
| --- | --- | --- |
| `GET /api/merchants/bilt-hq-local` | Bilt HQ, 837 Washington Street | 1.5 miles (2,414.016 m) |
| `GET /api/merchants/bilt-hq` | Bilt HQ, 837 Washington Street | 5 miles (8,046.72 m) |
| `GET /api/merchants/chelsea-market` | Chelsea Market, 75 Ninth Avenue | 800 m |

## Local setup

1. Use the backend from `main`. From the repository root, run `npm ci` with Node.js 24 or newer, then run `BILT_MEMBER_ENABLED=1 npm start`.
2. Open [Customer](http://localhost:45454/?view=customer) and select **Connect Bilt**. Sign in with your own account on Bilt’s site.
3. In the same browser, open the [local Bilt HQ endpoint](http://localhost:45454/api/merchants/bilt-hq-local) or the [five-mile Bilt HQ endpoint](http://localhost:45454/api/merchants/bilt-hq). Confirm `biltStatus` and `coverage.liveListings` after the first search finishes.

Call the API with a relative URL from the browser origin that serves Pulse. The local app, its session cookie, and Bilt’s sign-in callback use `http://localhost:45454`. Use that origin for live integration testing. The standalone Vite preview on port 5173 is a separate origin.

If you’re wiring up your own sign-in button, send `POST /api/member/connect` with a JSON body of `{}` and navigate to the response’s `redirect` URL. Bilt returns the browser to the customer view. Read `memberConnected` and `memberRevision` from `GET /api/state`. Use the revision to trigger a fresh directory read when the account connection changes. `POST /api/member/disconnect` with `{}` clears the connection and server-side directory cache. Clear any previously loaded Bilt listings from client state on disconnect or account change.

Pulse keeps the Bilt access token server-side. Use the browser’s existing session cookie.

## Fetch from the frontend

```ts
type MerchantArea = 'bilt-hq-local' | 'bilt-hq' | 'chelsea-market';

async function loadMerchantDirectory(area: MerchantArea, signal?: AbortSignal) {
  const response = await fetch(`/api/merchants/${area}`, {
    credentials: 'same-origin',
    signal,
  });

  if (response.status === 401) return { reconnect: true } as const;
  if (!response.ok) throw new Error(`Merchant directory returned HTTP ${response.status}`);

  return { directory: await response.json() } as const;
}
```

Use `area.lat`, `area.lng`, and `area.radiusMeters` for the map center and search ring. Draw markers from `merchants[].location`, with `merchants[].id` as the key. Several locations can share coordinates, so group by pin while keeping each merchant selectable. When combining results from both endpoints, use `biltMerchantId` to identify the same Bilt listing across areas. `distanceMeters` is measured from the endpoint’s center and is rounded to whole meters.

The first request can take longer while Pulse queries Bilt and resolves addresses. Load once when the user selects an area or connects Bilt. Use an abort signal when they switch areas. Each directory has its own five-minute cache per signed-in session for successful or partial reads. Repeated requests for the same directory share the in-progress search.

## Response

The example uses a fictional listing.

```json
{
  "area": {
    "id": "bilt-hq",
    "name": "Bilt HQ",
    "address": "837 Washington Street, New York, NY",
    "lat": 40.7405942,
    "lng": -74.0075211,
    "radiusMeters": 8046.72
  },
  "biltStatus": "ok",
  "checkedAt": "2026-12-12T21:00:00.000Z",
  "coverage": {
    "searchedAreas": 10,
    "plannedAreas": 10,
    "searchedQueries": 16,
    "plannedQueries": 16,
    "listingLimit": 840,
    "liveListings": 1,
    "withDiningMultiplier": 0,
    "moreAvailable": true,
    "rateLimited": false,
    "unresolvedLocations": 0
  },
  "merchants": [
    {
      "id": "bilt:example-cafe",
      "biltMerchantId": "example-cafe",
      "source": "bilt_mcp",
      "name": "Example Cafe",
      "address": "12 Example Street, New York, NY",
      "location": { "lat": 40.7405942, "lng": -74.0075211, "source": "nyc_geosearch" },
      "distanceMeters": 0,
      "category": "DINING",
      "cuisine": null,
      "rating": null,
      "priceRange": null,
      "description": null,
      "diningPartner": null,
      "website": null,
      "mapUrl": null,
      "logo": null
    }
  ]
}
```

| Field | How to use it |
| --- | --- |
| `checkedAt` | ISO timestamp after a search attempt. It can be `null` before a search. |
| `coverage` | Can be `null` if the search has yet to run or fails before coverage is available. |
| `coverage.liveListings` | Number of Bilt listings returned. Use this for the Bilt count because `merchants` can also contain public fallback pins. |
| `coverage.withDiningMultiplier` | Number of Bilt listings with a confirmed restaurant bonus multiplier. |
| `coverage.searchedAreas`, `coverage.searchedQueries` | Completed search points and queries. Compare with `plannedAreas` and `plannedQueries` when coverage is partial. |
| `coverage.moreAvailable` | Bilt reported additional ranked results or Pulse omitted results above its `listingLimit` cap. |
| `coverage.rateLimited` | A Bilt rate limit stopped the search early. |
| `coverage.unresolvedLocations` | Available on both Bilt HQ routes. Number of candidates without a usable pin. Those candidates are omitted from `merchants`. |
| `merchants[].source` | `bilt_mcp` for a Bilt merchant record or `public` for a Pulse fallback. Use `diningPartner === true` before showing a dining-partner label. |
| `merchants[].diningRewards` | Bilt's restaurant rewards for this member session, or `null` when unavailable. `multiplier` is the restaurant bonus when Bilt supplies a clear, single rate. `bonuses[]` includes Bilt's offer text, value, and terms. Keep conditions with the rate when showing it. |
| `merchants[].location.source` | `bilt_mcp`, `nyc_geosearch`, `us_census_geocoder`, `public_map`, or `market_building`. The Census source is an estimated street location. The market-building source is an approximate shared pin. |

Bilt listings include `biltMerchantId`. `address`, `website`, `mapUrl`, and `logo` can be `null`. Bilt metadata such as rating, cuisine, price range, description, and dining partner status can also be `null`. Public listings omit Bilt-specific fields. Some logos use same-origin paths.

The dining bonus comes from the offers attached to the MCP merchant record. Card earning rates and combined totals are excluded. A missing multiplier means Pulse could not verify a single restaurant rate. Keep results scoped to the connected browser session.

## Handle status in the UI

| `biltStatus` | UI behavior |
| --- | --- |
| `ok` | Show the listings and the live count. |
| `partial` | Show the listings returned. Indicate that some searches could not finish. |
| `no_matches` | Show any public pins and an empty state for Bilt results. |
| `unavailable` | Show any public pins and a temporary Bilt status. |
| `connect_bilt` | Keep public pins visible and offer Bilt sign-in. |
| `disabled` | Show public pins. Enable `BILT_MEMBER_ENABLED=1` locally to test Bilt results. |

These statuses can come back with HTTP 200. An HTTP 401 means the member session expired, changed, or was rejected. Prompt the user to reconnect. On 403, check the request origin and run the integrated app at `localhost:45454`.

## Scope and verification

Both Bilt HQ directories search on the New York side and use the Census state boundary to check coordinates before returning pins. The local directory covers shops, fitness, and pharmacies alongside dining. Bilt’s ranked results determine which merchants surface, so the number returned can vary. Use the directory for customer map pins and the workspace IDs in `GET /api/state` for offer and checkout actions. In demo mode, the merchant map reads `demoCustomers` from the merchant-authorized workspace state. [U.S. Census state boundaries](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0)

Run `npm test` for radius, New York boundary, geocoding, and rate-limit coverage. Use the signed-in steps above to measure the live Bilt count for your session.

[Bilt Member MCP](https://mcp.bilt.com/docs) · [NYC GeoSearch](https://geosearch.planninglabs.nyc/docs/) · [U.S. Census Geocoding Services](https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html)
