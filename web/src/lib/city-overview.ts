export type CityOverviewData = {
  origin: { lat: number; lon: number };
  bounds: { s: number; n: number; w: number; e: number };
  sourceBuildings: number;
  blocks: number[];
  roads: number[];
  shoreline: [number, number][][][];
};

let pending: Promise<CityOverviewData> | null = null;
export function loadCityOverview(): Promise<CityOverviewData> {
  const url = '/maps/assets/nyc-overview.js';
  pending ??= import(/* @vite-ignore */ url).then((module) => {
    const data = module.default as CityOverviewData;
    if (!data || !Array.isArray(data.blocks) || data.blocks.length % 4 || !Array.isArray(data.roads) || data.roads.length % 4 || !Array.isArray(data.shoreline)) {
      throw new Error('City overview data is unavailable.');
    }
    return data;
  }).catch((error) => { pending = null; throw error; });
  return pending;
}

export const cityCameraFar = (maximumDistance: number) => Math.max(60000, maximumDistance * 3);
