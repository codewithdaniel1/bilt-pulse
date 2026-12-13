# Pulse frontend style

This records the existing UI decisions for future work. Keep the current visual language when changing a feature.

- **Stack:** React, TypeScript, Vite, Tailwind CSS 4, Radix primitives and shadcn style components in `web/src/components/ui`. Reuse those components before adding another library. `components.json` selects shadcn's `new-york` style and Lucide icons. The segmented control adapts Watermelon UI's continuous tabs.
- **Type:** Schibsted Grotesk for body, display and numbers. It is served from `/fonts/geist.woff2`; the filename is a legacy serving path, not the font family. Headings are bold with tight tracking. Supporting copy stays sentence case and readable.
- **Color:** ink `#000000`, paper `#ffffff`, graphite `#3a3a3a`, slate `#686868`, rule `#e3e3e3`, mist `#f3f3f3`. Semantic Tailwind aliases are in `web/src/styles.css`. Use black for primary actions and important state, grey for hierarchy, and avoid unrelated accent colors or gradients.
- **Structure:** merchant and customer workspaces share the compact Pulse header. Each has a left control panel and an interactive city map on the right at desktop sizes. On small screens, the map opens over the customer view. Account switching lives in the Accounts footer menu. Sheets and dialogs use the existing Radix surfaces.
- **Shape and motion:** controls have 6–9 px corners, major surfaces about 14–20 px. Hairline rules separate content. Motion confirms state changes; map and offer interactions can animate, while reduced motion remains usable. Use existing `motion/react` patterns and the `data-ui-motion` surface transitions.
- **Copy:** plain, concise action labels. State the actual order, payment and Bilt connection status. Bilt's live member data and staging checkout are separate; never imply a staging purchase earned real member points.
