// Export a workspace's transaction record.
// Usage: node scripts/export-orders.mjs data/11th-street-cafe.sqlite.insights.sqlite [csv|json] > transactions.csv
import { readFileSync } from 'node:fs';
import { openInsights, ordersCsv, transactions } from '../lib/insights.mjs';

const [path, format = 'csv'] = process.argv.slice(2);
if (!path || !['csv', 'json'].includes(format)) {
  console.error('Usage: node scripts/export-orders.mjs <workspace>.insights.sqlite [csv|json] > transactions.csv');
  process.exit(1);
}
const menu = JSON.parse(readFileSync(new URL('../lib/11th-street-menu.json', import.meta.url)));
const db = openInsights(path);
process.stdout.write(format === 'csv' ? ordersCsv(db, menu) : `${JSON.stringify(transactions(db, menu), null, 1)}\n`);
db.close();
