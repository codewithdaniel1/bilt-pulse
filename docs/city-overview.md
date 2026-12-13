# City map overview

The detailed Chelsea building tiles remain in `web/src/data/city/city.json`. At wide zoom levels, `CityOverview` adds an 80-meter aggregated building-and-street layer sourced from the DAO NYC model. The overview represents 1,081,000 source buildings across the five boroughs using 84,306 instanced blocks and 159,774 street segments. This keeps the detailed local map and its animation path intact while making the full city visible at overview scale.

The overview JSON is loaded on map mount from `/maps/assets/nyc-overview.js`, separate from the initial app bundle. Vite emits that module into `web/dist/assets/`; the existing server map-asset route serves it. The shoreline comes from NYC Department of City Planning's borough boundaries, clipped to mean high tide. Its polygon lines are simplified by at most one meter and loaded with the overview geometry. The far camera plane, depth precision and distance fog adjust to zoom so the overview stays visible.

Regenerate from a local checkout of the DAO city data with:

```sh
node scripts/import-city-overview.mjs /path/to/DAO
npm run build
```

The importer checks that the building source and detailed map use the same origin, then fetches the official borough boundary GeoJSON. A local copy of that GeoJSON can be supplied as the second argument. No credentials or personal location data are part of the overview asset. [NYC DCP boundary layer](https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/ArcGIS/rest/services/v_NYC_Borough_Boundary/FeatureServer/0)
