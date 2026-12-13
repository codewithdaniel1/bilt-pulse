# Frontend audit

Reviewed customer discovery, swipe cards, filters, reservations, checkout, customer settings, accounts, merchant workspaces, shared controls, maps, and navigation using the Impeccable audit playbook.

This is a source and automated-test audit. Browser discovery returned “The browser access host is unavailable.” Desktop/mobile screenshots, real touch gestures, screen-reader output, computed contrast, and visual animation timing could not be verified. Scores below are provisional implementation assessments, not WCAG certification or runtime performance measurements.

## Implementation integrity

The interface now uses Radix Dialog, DropdownMenu, and Select for protected focus, account menus, and shop selection, plus shared Button/Input components. The black-and-white palette, existing pictures, and existing menu prices remain. The detector originally identified two overshooting easing curves; both were replaced. Its final full-source scan reported no findings.

| Dimension | Score / 4 | Evidence and limitation |
| --- | --- | --- |
| Accessibility | 3 | Named controls, labeled card fields, Radix focus management, range focus outlines, keyboard-aware carousel pause, reduced-motion handling. Screen-reader and computed contrast checks remain unverified. |
| Performance | 2 | Stable card identities, settled radius updates, asynchronous building construction, map visibility handling. Large initial bundle remains. |
| Responsive behavior | 3 | Matching sidebar breakpoints, separate scrolling content/footer, bounded map cards, coarse-pointer targets. Physical touch and real narrow-screen rendering remain unverified. |
| Theming | 3 | Shared monochrome tokens and consistent action corner treatment. Some map colors and legacy size/radius utilities remain local. Light-only mode is intentional. |
| Implementation integrity | 3 | Shared framework primitives and in-app navigation; clear test-payment boundary. Preview account state and live Bilt state remain separate systems. |
| Total | 14 / 20 | Good source-level baseline; browser verification and bundle work remain. |

## Fixed findings

- **P1: Radius changes remounted the swipe stack.** The stack had a key derived from its changing membership, blanking canvas photographs on each remount. Cards now retain identity by merchant, and deck membership settles for 180 ms while the map/radius control continues updating. Filtering a card out uses an immediate replacement rather than a swipe exit.
- **P1: Reduced-motion CSS could accelerate automatic card changes.** The global animation-duration reduction also affected the countdown. Reduced motion now disables automatic progression, and MotionConfig honors the user preference. Keyboard focus and radius gestures pause progression; interrupted drags reset their state.
- **P1: Settings and filter actions were confused.** The header now has one labeled Filters action. Settings is a separate customer-only footer control. The duplicate Filters action was removed.
- **P1: Footer placement depended on the scrolled content.** Both sidebars now have a bounded content scroller and a nonshrinking footer. Accounts remains separate from the scrolling results on desktop.
- **P1: Workspace switches reloaded the document.** Internal account, navigation, map, and shop-selector links now use History API navigation. External authentication/payment redirects retain their existing behavior. Merchant selection and the mounted sidebar state are preserved across role switches; only the active 3D map is mounted.
- **P1: Checkout actions could bypass order review.** Reservation actions now open dedicated checkout. The order, pickup location, rewards, payment action, pending state, expiry, and errors are presented together.
- **P1: Unspecified button types could submit checkout accidentally.** Shared buttons now default to type=button; order/access form submissions are explicit.
- **P2: Swipe overlays could exceed a narrow map column.** Map cards and detail surfaces have a maximum width relative to their containing map.
- **P2: Touch controls and range focus.** Coarse-pointer controls have a 44 px minimum target. Hidden range inputs have a visible wrapper focus indicator, and card dragging permits vertical touch scrolling.
- **P2: Account information appeared in merchant content.** Connected customer account details were moved to customer settings. Merchant content retains business details; both roles have a general Accounts footer for switching/sign-in/logout.
- **P3: Disconnected motion styles.** Settings uses a slide sheet, menus and checkout use short surface transitions, and workspace navigation has a short entrance. Radix data-state animations include closing states and respect reduced motion.

## Remaining findings

### P1: Large initial frontend payload

- **Location:** `vite.config.ts`, `web/src/components/map/CityMap.tsx`, `web/src/components/ui/photo.tsx`.
- **Impact:** The build emits approximately 3.38 MB of JavaScript, approximately 1.21 MB gzip. Inline photographs, map data, and the 3D stack all arrive in the initial bundle. This is an asset-size observation, not a measured loading-time claim.
- **Recommendation:** Use `$impeccable optimize` to separate map/data assets and load the 3D stack on demand, coordinating server static-file/CSP support. Do not remove existing photos to solve this.

### P2: Preview accounts and live membership have different state sources

- **Location:** `web/src/lib/customer-accounts.ts`, `web/src/lib/member.ts`, `web/src/components/CustomerSettings.tsx`.
- **Impact:** Local account toggles support the presentation environment; enabled live membership is authenticated through server routes. A local connection is not proof of live Bilt authentication. Settings states should not be used to authorize real payment.
- **Recommendation:** Use `$impeccable harden` to unify the displayed account state when live authentication is ready. Keep server-confirmed payment eligibility authoritative. Current test-card checkout never sends the entered card fields.

### P2: Live interaction verification is incomplete

- **Location:** All rendered surfaces, particularly sidebar/footer layout, swipe gestures, Radix menu focus return, and settings slide timing.
- **Impact:** Source checks cannot establish the absence of visual clipping, actual touch cancellation problems, or screen-reader issues.
- **Recommendation:** Use `$impeccable adapt` for one batched desktop/mobile inspection when browser access is restored, then `$impeccable polish` for the resulting verified issues. No visual pass is claimed here.

## Verification

- TypeScript checking passed.
- All seven Node test entry files passed, including frontend behavioral checks for reserved-item identity, pending checkout, duplicate/expired reservations, pickup removal, location privacy, disconnected-account races, radius selection stability, test-card request boundaries, and navigation without document reloads.
- Production build passed.
- Impeccable detector scanned `web/src` with no remaining findings after the two easing fixes.
- Source whitespace checks exclude generated build artifacts.

The new test-card form accepts arbitrary test details without Luhn or bank validation. It submits the existing reservation identifier only; the card inputs have no name attributes and are not serialized, stored, or transmitted by the application. Live/staging checkout still uses the supported hosted Bilt path.

## Follow-up: merchant visibility and vertical focus

- Imported server and library files from origin/main commit `080ead3`; frontend source hashes were compared before/after import and were unchanged by that import.
- Merchant profiles omit coordinates, group inventory/menu information, and collapse overflow categories.
- Known backend shops remain discoverable even with zero available offers. Their profile state does not invent discounts or menu prices. Customer map pins use the same backend merchant locations.
- The offers list gives one item larger visual emphasis. A passive, requestAnimationFrame-throttled scroll listener reads card top edges and changes emphasis at a consistent threshold. Scroll anchoring is disabled within the results scroller to avoid layout compensation during expansion. Keyboard focus can also select the emphasized card.
- Customer discovery now sends the exact selected radius supported by the imported backend rather than rounding to the previous 0.25/0.5/1-mile API choices.
- These follow-up layouts still require real browser/touch verification when the browser host returns.

## Motion follow-up

- Customer catalogue uses native scroll timelines for subtle emphasis; removed JavaScript scroll measurements, React updates, snap points, and scroll-position correction. Unsupported browsers retain a static readable list.
- Catalogue cards keep stable layout dimensions. The customer shell and footer stay fixed; only the catalogue scrolls. Activity opens above its trigger.
- Shared buttons use explicit transition properties; offer panels, menus, merchant transitions, and notifications use consistent short easing. Reduced-motion preferences remain supported.
- Custom customer price limit accepts dollar amounts with up to two decimal places and feeds the existing budget filter in cents. Presets and clear filters reset the custom field.
- Installed ten skills from https://github.com/emilkowalski/skills: animate, animation-performance, choreograph, fix-layout-shift, gestures, improve-animations, interrupt-ui, mobile-native, remove-animations, review-animations. Selected for relevance; no claim of an independently ranked top ten.
- Typecheck, Node tests, and production builds passed during this follow-up. Browser animation smoothness has not been visually verified because the browser host was unavailable.
