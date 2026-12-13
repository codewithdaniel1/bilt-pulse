// Netlify entry: runs the Pulse server unchanged inside the function, on a private local port, and
// forwards each request to it. State (SQLite in /tmp, sessions in memory) lasts as long as the
// function instance stays warm; a cold start begins from fresh seeded data.
import { request } from 'node:http';
import { createPulseServer, readConfig } from '../../server.mjs';

let port;
function start() {
  port ??= new Promise((resolve, reject) => {
    const origin = process.env.URL ?? 'https://localhost';
    const config = readConfig({
      ...process.env,
      PULSE_HOSTED: '1',
      PULSE_URL: origin,
      PULSE_DB_PATH: process.env.PULSE_DB_PATH ?? '/tmp/pulse/11th-street-cafe.sqlite',
      BILT_MEMBER_ENABLED: process.env.BILT_MEMBER_ENABLED ?? '0',
    });
    const server = createPulseServer(config);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  return port;
}

// Hop-by-hop headers belong to each connection, not to the forwarded request or response.
const hop = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection']);

export default async (incoming) => {
  const local = await start();
  const url = new URL(incoming.url);
  const headers = {};
  incoming.headers.forEach((value, key) => { if (!hop.has(key)) headers[key] = value; });
  headers.host = url.host; // the server only answers requests addressed to its own origin
  const body = ['GET', 'HEAD'].includes(incoming.method) ? null : Buffer.from(await incoming.arrayBuffer());
  const { status, head, data } = await new Promise((resolve, reject) => {
    const outgoing = request({ host: '127.0.0.1', port: local, method: incoming.method, path: url.pathname + url.search, headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, head: response.headers, data: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    outgoing.on('error', reject);
    outgoing.end(body ?? undefined);
  });
  const out = new Headers();
  for (const [key, value] of Object.entries(head)) {
    if (hop.has(key) || value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) out.append(key, v);
  }
  const empty = incoming.method === 'HEAD' || status === 204 || status === 304;
  return new Response(empty ? null : data, { status, headers: out });
};

// Files in public/ come straight from Netlify's CDN; only what isn't a file (the API, /, callbacks) reaches the server.
export const config = { path: '/*', preferStatic: true };
