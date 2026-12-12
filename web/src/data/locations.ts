// The server's merchant directory, shared as-is so the map and the API agree on every shop.
import { merchantLocations } from '../../../lib/merchant-locations.mjs';

export { merchantLocations };
/** Where the server places a customer who starts discovery from Bilt HQ (demo mode). */
export const biltHq = { lat: 40.7405942, lng: -74.0075211 };
