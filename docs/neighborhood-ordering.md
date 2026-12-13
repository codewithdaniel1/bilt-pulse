# Neighborhood ordering

Every neighborhood offer now has an **Order for …** action. It records the selected dish and sale price, then shows **Place order** for confirmation. Confirmed orders appear in Activity with their savings and pickup approach. Rapid repeat clicks for the same dish and price reuse the pending reservation. Choosing a different dish or price replaces the unpaid reservation, and repeated confirmations do not create another order.

Neighborhood orders use the existing same-origin pickup store, with an opaque `local:` ID, original and sale prices, and a walking-duration approach plan. They do not invoke a payment provider, attach card details, or submit an order to an external restaurant. Merchant-dashboard offers retain their server reservation and checkout flow. Original menu-source links remain informational links rather than the primary action.

Per-item percentage badges were omitted at the user's request; current and original prices remain visible.

Tests cover the action label, item and price preservation, confirmation, duplicate protection, savings, approach timing, and invalid-price handling.
