# Google Maps route comparisons

Open a customer store panel and use **How to get there** to compare walking, cycling, transit, and driving for departure now. The fastest returned duration is selected initially; selecting another mode changes the directions link and route steps. Driving excludes parking and cycling excludes finding or unlocking a bicycle.

`POST /api/routes/compare` accepts `{ origin: { lat, lng }, destination: { lat, lng } }`. The server calls Google Routes API with a server-only `GOOGLE_MAPS_API_KEY`. No key is returned to the browser. The endpoint enforces the existing same-origin checks, validates coordinates, limits concurrent requests per session, and returns partial results if an individual travel mode is unavailable. Responses are not cached or persisted.

Google route summaries and steps are attributed to Google Maps. **Directions in Google Maps** opens the selected mode with both endpoints. Google route geometry is not drawn on the custom map. The existing map preview and discovery-list travel times remain independent estimates, labeled in the store panel; this feature does not replace every discovery-list estimate with a Google API request.

The key needs Routes API enabled and an active billing account. The server must be restarted after changing its environment. Test the integration with `node --test test/google-routes.test.mjs test/server-http.test.mjs web/tests/ui-flows.test.mjs`.
