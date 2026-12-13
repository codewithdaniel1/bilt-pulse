// Print the scrape list for the cafe: menu items worth comparing, our price, and the search term.
// Usage: node scripts/scrape-list.mjs > scrape-list.json
import { readFileSync } from 'node:fs';
import { scrapeList } from '../lib/scrape-list.mjs';
import { merchantLocations } from '../lib/merchant-locations.mjs';

const menu = JSON.parse(readFileSync(new URL('../lib/11th-street-menu.json', import.meta.url)));
const cafe = merchantLocations['11th-street-cafe'];
const output = {
  center: { lat: cafe.lat, lng: cafe.lng, address: cafe.address },
  radiusMiles: 1,
  rowFormat: { store_name: 'string', store_id: 'string', store_address: 'string', item_name: 'string', price: 'dollars', search: 'the search term below', source: 'grubhub, doordash, ...' },
  items: scrapeList(menu),
};
process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
