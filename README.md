# Bilt Pulse

A hackathon MVP for helping a merchant fill a quiet stretch or sell extra inventory. One merchant publishes one time-limited offer. A nearby customer opts in, reserves an item and checks out in the same journey. The merchant sees the reservation and completion counts.

## Run locally

Use Node.js 24 or newer.

```sh
npm install
npm start
```

Open [Bilt Pulse](http://localhost:45454). The default **Local demo** uses Juniper Coffee, a fictional merchant. Open **Nearby offers** in a second window and choose **Nearby** under simulated locations, then approve and launch the offer on the merchant dashboard. Reserve it and complete the demo checkout. The merchant dashboard updates automatically. Choose **Outside radius** or **Turn off** to exercise discovery eligibility.

After checkout, **Transactions** shows the recent completed Pulse orders for that browser session. Each entry lists the item, merchant, amount and checkout mode. New orders include the time Pulse recorded completion.

The merchant can choose **Edit offer** and **Relaunch offer** to apply revised terms to new reservations. **End offer** closes discovery for the current launch. **Delete offer** removes it from the merchant’s current view. Existing reservations keep their original terms, and completed orders remain in Transactions.

Choose **Reset demo** below the merchant profile to clear local demo offers, reservations, and transactions and restore the sample inventory for another rehearsal.

**Use my location** uses foreground browser geolocation. The simulated shop is in New York City. A fresh, sufficiently accurate fix must be within both the merchant and customer radii. The server holds only the latest location in memory and clears it after five minutes or when discovery is turned off. The demo completion simulates checkout without any payment.

The app runs on localhost using Node and SQLite. The frontend is React, Vite, Tailwind CSS 4 and Three.js, in `web/`. `npm run build` compiles it into `public/` (`index.html`, `app.js`, `style.css`), the files `server.mjs` serves, and the built files are committed so `npm start` works without a build. Run `npm run dev` beside `npm start` for hot reload at http://localhost:5173. The workspace data (merchants, offers, reservations, points) lives in `web/src/data` and the browser's local storage, so the merchant and customer tabs stay in sync.

The neighborhood map uses building and street tiles from the DAO city model (`npm run import:city`) and NYC DOT pedestrian demand plus hourly counter data (`node scripts/import-foot-traffic.mjs`). Both write to `web/src/data/city/`. The UI typeface is Schibsted Grotesk (OFL); it ships at `/fonts/geist.woff2` because that is the font path `server.mjs` serves. For another rehearsal with a fresh inventory batch, start with a new file, for example `PULSE_DB_PATH=data/rehearsal-2.sqlite npm start`.

### Working with collaborators

Each collaborator signs in with their own Bilt account on their own localhost instance. Keep credentials in your local `.env` and commit only the blank `.env.example` template. Keep local databases, private keys, logs and real account exports out of commits, issues and screenshots. Review changes to dependencies and server code before running a collaborator’s branch with live credentials.

## Bilt staging

### Verify Member MCP on its own

Run `BILT_MEMBER_ENABLED=1 npm start` and open [Nearby offers](http://localhost:45454/?view=customer). Click **Connect Bilt** and sign in on Bilt’s site. The customer view loads your Bilt Points balance from Member MCP and has a **Refresh points** button. Click **Find my Bilt benefits** to see dining benefits from the live `get_offers` result alongside the local offer. Pulse highlights any benefit text that names that merchant. Bilt’s benefit terms apply. Reserve the offer and click **Complete demo checkout** to see the simulated order on the merchant dashboard. The demo needs no card details.

If you have a Bilt Card, the total credit limit loads automatically alongside your points. The amount is visible in your signed-in customer view and clears when you disconnect.

### Verify Checkout and run the integrated flow

1. Copy `.env.example` to `.env` and enter the sponsor staging credential. Run `npm run check:checkout` to check token issuance and session-read access independently of the catalog. The command uses a fresh order ID for its read and creates no checkout session.
2. Switch to `PULSE_MODE=staging` and fill in the confirmed merchant, item, coordinates and price. Set a private merchant workspace access code.
3. Launch the supported item. The customer uses location discovery, reserves the offer, connects their own Bilt account, and checks Bilt member offers before opening hosted guest checkout. The member connection uses the exact localhost OAuth callback, PKCE and the documented read-only `get_offers` tool. The app checks the live tool schema before calling it and shows the returned data to the member.
4. Use a Bilt staging test card from the official quick start and dummy contact details on the hosted page, such as `Demo Customer` and `pulse-demo@example.com`. Pulse sends a generated test customer ID or the sponsor’s configured dummy ID. On return, the app checks the hosted session server-side. The merchant can also check pending sessions from the dashboard. Completion counts update when Bilt reports a completed session with a payment reference and matching offer amount. The browser return is a prompt to check status.

The sponsor’s one-merchant staging restriction applies to the integrated demo. Use the supported checkout item from launch through payment. A limited-quantity offer at the supported price is available while discount support is being confirmed. The showcase remains one merchant, one offer and one customer journey.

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

Demo product photo by [Mathias Reding on Unsplash](https://unsplash.com/photos/a-cup-of-coffee-and-a-croissant-on-a-table-RJCODpGceTQ).
