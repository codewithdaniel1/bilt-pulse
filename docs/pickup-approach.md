# Incoming-order map tracking

Reserve an offer at a merchant-dashboard workspace, then open that merchant's dashboard. The newest incoming order is selected automatically. Its pickup ID appears both in **Incoming orders** and on the map. Selecting an older order focuses its route instead; Escape clears that selection.

The local checkout flow starts the customer's approach when the reservation is recorded. The initial route runs from the customer map's current origin to the merchant, using the existing street-network routing and foot-traffic estimate. Travel duration comes from that route's seconds, rather than a fixed countdown. Position progresses proportionally along the route's segments; remaining minutes count down to **Arrived at the shop**. Payment and **Mark collected** remain separate actions.

Each pickup has its own plan, so multiple orders can approach independently. Starting a second approach does not stop the first. The customer can stop tracking from **Your pickups**, or start it again. Outside local checkout mode, the customer starts the approach explicitly.

Only the route, start time and duration are stored. Both views derive position from the clock, allowing refreshes and background tabs to catch up without per-second storage writes or intervals for each customer. The map refreshes while the merchant view is visible, dropping back to its normal cadence after movement ends. Collection and cancellation clear the plan and location; expired unpaid reservations disappear from the arrival view.

This is same-origin browser coordination: customer and merchant views in the same browser/profile share pickup records. It is not cross-device tracking. Approach tracking does not request device location itself. When a customer explicitly selects browser location for browsing, its routes can start at that fix; route progress still does not assert a live GPS stream. The tag uses an opaque pickup ID rather than account identity.

## Getting there: walk, subway or bike

Every shop's trip is planned door to door by `travelRoute` (`web/src/lib/transit.ts`). In **Fastest** mode (the default) it compares walking with transit and takes whichever arrives first. Transit covers subway and bus, with changes allowed. A shop around the corner is walked; a shop across the river usually rides. Fastest does not assume the customer has a bike. The store panel's **How to get there** control can force **Walk**, **Subway** or **Bike**. Bike rides use the same street network at about 9.5 mph, plus 90 seconds to unlock and lock up. Directions open in Google Maps (`travelmode`) and Apple Maps (`mode`) in the matching walking, transit or cycling mode. The choice is saved in `localStorage` (`pulse.travelMode`) and applies to list times, the map route, directions links and new approach plans. If Subway has no stop within a short walk, the panel says so and shows the walk.

Transit data comes from MTA NYCT GTFS: subway, plus Manhattan, Brooklyn, Queens and Bronx buses within 11 km of the shop. For each line and direction, `scripts/import-transit.mjs` keeps one weekday-midday stop pattern, with real stop-to-stop ride times and the midday headway, and writes `web/src/data/city/transit.json`. The planner runs Dijkstra over stops and on-board positions:
- Walks to and from stops (up to 1 km) and walking changes (up to 300 m) are 1.3× the crow-flies distance.
- Each boarding expects half the headway in waiting time, capped at 10 minutes.
- Each end of a subway ride adds 90 s for stairs and fare control.
These timings are schedule estimates, not live arrivals.

On the map, walking legs are dashed and rides are solid in the line's colour, with a ring at each boarding and alighting stop. Approach plans for transit trips store a time at each route point, so tracked progress walks, waits at the platform, then moves at ride speed.

Regenerate the transit table with `npm run import:transit -- <extracted GTFS dirs...>`. Download the feeds from `http://web.mta.info/developers/data/nyct/subway/google_transit.zip` and `.../nyct/bus/google_transit_{manhattan,brooklyn,queens,bronx}.zip`.

Relevant code: `web/src/lib/transit.ts`, `web/src/lib/route.ts`, `web/src/lib/approach.ts`, `web/src/lib/orders.ts`, `web/src/components/ApproachSharing.tsx`, `web/src/components/IncomingOrders.tsx`, and the customer/merchant views. Tests cover distance-based duration, exact midpoint progression, independent customers, arrival without payment/collection, persisted progress, malformed routes, and device-location isolation.
