import type { MapMarker } from '@/components/map/CityMap';

/** Keep offers inside the chosen radius while showing the full signed-in Bilt directory. */
/** Pins inside the customer's distance (directory listings use their own, wider radius). Bilt is not required to browse. */
export function customerMapMarkers(markers: MapMarker[], center: [number, number], radiusMetres: number, directoryRadiusMetres = radiusMetres): MapMarker[] {
  return uniqueShopMarkers(markers.filter((marker) => {
    const distance = Math.hypot(marker.position[0] - center[0], marker.position[1] - center[1]);
    return !hiddenMerchant(marker) && distance <= (marker.id.startsWith('place:') ? directoryRadiusMetres : radiusMetres);
  }));
}

function hiddenMerchant(marker: MapMarker) {
  const names = /^(?:catch(?: nyc?| new york)?|kobrick coffee(?: co\.?| company)?)$/i;
  return names.test(marker.title.trim()) || names.test(marker.detail.trim());
}

/** Directory entries, workspace pins and offers can describe the same shop. */
export function uniqueShopMarkers(markers: MapMarker[]): MapMarker[] {
  const shops = new Map<string, MapMarker>();
  const workspacePins = new Map<string, MapMarker>();
  const workspace = (marker: MapMarker) => /^(?:shop|server):/.test(marker.id);
  const priority = (marker: MapMarker) => (marker.active ? 100 : marker.highlighted ? 50 : 0)
    + (marker.id.startsWith('server:') ? 40 : marker.id.startsWith('shop:') ? 30 : marker.id.startsWith('demo:') ? 20 : 10);
  const names = (marker: MapMarker) => [marker.title, marker.detail].map((name) => name.toLowerCase()
    .replace(/\b(?:co|company|nyc|new york|ny)\b/g, '').replace(/[^a-z0-9]/g, '')).filter(Boolean);
  for (const marker of markers) {
    if (marker.hidden) continue;
    const id = marker.id.replace(/^(?:place|shop|server|demo):/, '');
    // Some directory branches have a provider ID rather than our workspace ID.
    // Match those only against a workspace at the same location, never another branch.
    const alias = shops.has(id) ? undefined : [...(workspace(marker) ? shops : workspacePins)].find(([, other]) => (workspace(marker) || workspace(other))
      && Math.hypot(marker.position[0] - other.position[0], marker.position[1] - other.position[1]) <= 25
      && names(marker).some((name) => names(other).includes(name)));
    const key = alias?.[0] ?? id;
    const existing = shops.get(key);
    if (!existing || priority(marker) > priority(existing)) shops.set(key, marker);
    if (workspace(marker)) workspacePins.set(key, marker);
  }
  return [...shops.values()];
}
