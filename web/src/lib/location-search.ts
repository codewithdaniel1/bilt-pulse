export type LocationResult = { label: string; detail?: string; lat: number; lng: number };

export async function searchNycLocations(query: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<LocationResult[]> {
  const response = await fetcher(`/api/locations/search?${new URLSearchParams({ q: query })}`, { signal });
  if (!response.ok) throw new Error('Location search is unavailable. Try again.');
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('locations' in data) || !Array.isArray(data.locations)) return [];
  return data.locations.filter((location: unknown): location is LocationResult => {
    if (!location || typeof location !== 'object') return false;
    const item = location as Partial<LocationResult>;
    return typeof item.label === 'string' && typeof item.lat === 'number' && typeof item.lng === 'number' &&
      Number.isFinite(item.lat) && Number.isFinite(item.lng);
  });
}
