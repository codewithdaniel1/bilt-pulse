const bounds = { south: 40.4774, north: 40.9176, west: -74.2591, east: -73.7004 };

export async function searchNycPlaces(query, { key, fetcher = fetch, signal } = {}) {
  if (!key) throw new Error('Google Maps location search is not configured.');
  const response = await fetcher('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
    },
    body: JSON.stringify({
      textQuery: query,
      pageSize: 8,
      regionCode: 'US',
      locationBias: { rectangle: { low: { latitude: bounds.south, longitude: bounds.west },
        high: { latitude: bounds.north, longitude: bounds.east } } },
    }),
    signal,
  });
  if (!response.ok) throw new Error('Google Maps location search failed.');
  const data = await response.json();
  return (Array.isArray(data?.places) ? data.places : []).flatMap((place) => {
    const lat = place?.location?.latitude, lng = place?.location?.longitude;
    const name = place?.displayName?.text;
    if (typeof name !== 'string' || !name.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < bounds.south || lat > bounds.north || lng < bounds.west || lng > bounds.east) return [];
    const address = typeof place.formattedAddress === 'string' ? place.formattedAddress.replace(/, USA$/, '') : '';
    return [{ label: name, detail: address, lat, lng }];
  });
}
