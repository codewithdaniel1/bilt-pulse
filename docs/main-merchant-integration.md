# Merchant dashboard integration

Source: `origin/main` at `ce3832f` (fetched December 12, 2026).

The backend integrates main's stock-capacity calculation, constrained advisor launch plans, neighborhood Bilt aggregates, provider-compatible model requests, and sign-in return to the merchant analytics panel. Three-way merging preserves this branch's analytics optimizations, receipt savings, callback diagnostics, and public-menu/photo routes.

The merchant view now opens **Sales & insights** as a dedicated page. It includes revenue and profit trends, sales-channel shares, demand heatmap, product performance, competitor comparisons, and the offer advisor. **Review offer** carries the suggested item, duration, radius, quantity and timing into the existing editable launch flow. Scheduling supports half-hour boundaries. The customer layout, food photos, map interactions and incoming-pickup tracking remain this branch's implementation.

Model input contains business facts and neighborhood aggregates, not member tokens, points balances, card limits or raw MCP responses. Unreadable model replies log a finish reason rather than reply content.

Validation: `npm test`, `npm run typecheck`, `npm run build`. Added coverage exercises the advisor HTTP contract and launch choices, analytics sign-in return with diagnostics, and accessible channel-chart totals and percentages. Model HTTP requests are mocked; these checks do not establish live provider availability.

The running Node process needs a restart to load backend changes. Bilt sessions are in memory, so restarting requires another sign-in; saved database orders and offers are preserved.
