# Bilt Pulse

A hackathon MVP for helping a merchant fill a quiet stretch or sell extra inventory. One merchant publishes one time-limited offer. A nearby customer opts in, reserves an item and checks out in the same journey. The merchant sees the reservation and completion counts.

## Run locally

Use Node.js 24 or newer.

```sh
npm install
npm start
```

Open [Bilt Pulse](http://localhost:45454). The default **Local demo** uses Juniper Coffee, a fictional merchant. Open **Nearby offers** in a second window and choose **Nearby** under simulated locations, then approve and launch the offer on the merchant dashboard. Reserve it and complete the demo checkout. The merchant dashboard updates automatically. Choose **Outside radius** or **Turn off** to exercise discovery eligibility.

**Use my location** uses foreground browser geolocation. The simulated shop is in New York City. A fresh, sufficiently accurate fix must be within both the merchant and customer radii. The server holds only the latest location in memory and clears it after five minutes or when discovery is turned off. The demo completion simulates checkout without any payment.

The app runs on localhost using Node, SQLite and a plain HTML/CSS/JavaScript frontend. The SQLite file persists offers and reservations, including checkout idempotency keys. Merchant access and Bilt tokens live in the local server session. For another rehearsal with a fresh inventory batch, start with a new file, for example `PULSE_DB_PATH=data/rehearsal-2.sqlite npm start`.

## Bilt staging

1. Copy `.env.example` to `.env`, switch to `PULSE_MODE=staging` and fill in the confirmed merchant, item, coordinates and price. Set a private merchant workspace access code and the sponsor staging credential in the local environment.
2. Launch the actual supported item. The customer uses location discovery, reserves the offer, connects their own Bilt account, and checks Bilt member offers before opening hosted guest checkout. The member connection uses the exact localhost OAuth callback, PKCE and the documented read-only `get_offers` tool. The app checks the live tool schema before calling it and shows the returned data to the member.
3. Use a Bilt staging test card from the official quick start. On return, the app checks the hosted session server-side. The merchant can also check pending sessions from the dashboard. Completion counts update when Bilt reports a completed session with a payment reference and matching offer amount. The browser return is a prompt to check status.

The sponsor’s one-merchant staging restriction applies to the integrated demo. Use the supported checkout item from launch through payment. A limited-quantity offer at the supported price is available while discount support is being confirmed. The showcase remains one merchant, one offer and one customer journey.

[Checkout SDK docs](https://developers.bilt.com/docs/#checkout-sdk/description/quick-start) · [Member MCP docs](https://mcp.bilt.com/docs)

## Status

- **Local** — merchant approval, dual-radius discovery, purchase reservations, simulated checkout and merchant feedback.
- **Live Bilt** — OAuth, read-only MCP tool discovery, staging session creation, hosted checkout and server-side reconciliation are wired. The guide credential returned HTTP 401 `unauthorized_client` from the documented staging token endpoint. A working staging credential, supported merchant and SKU, and an authorized member sign-in are needed to verify the complete staging journey.
- **Peri** — consultation is pending. Include the real business name, the person’s name and role, supporting evidence, and the workflow the consultation validated.

## Tests

```sh
npm test
```

Tests cover proximity, discount constraints, reservation expiry, inventory contention, idempotency, and the documented staging request and status contract using a fixture. The local journey was also checked in Chrome with separate desktop merchant and mobile customer sessions.

Demo product photo by [Mathias Reding on Unsplash](https://unsplash.com/photos/a-cup-of-coffee-and-a-croissant-on-a-table-RJCODpGceTQ).
