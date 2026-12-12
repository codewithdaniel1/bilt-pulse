// Modules shared with the server (plain JS in lib/).
declare module '*merchant-locations.mjs' {
  export const merchantLocations: Record<string, {
    id: string; name: string; address: string; neighborhood?: string; lat: number; lng: number;
    mapUrl?: string; logo?: string; gpsSource?: string; listingAliases?: string[];
  }>;
}
