import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import { isIP } from 'node:net';

export function publicAddress(address) {
  if (isIP(address) === 6) return /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:(?:0:|db8:)/i.test(address) && !/^2002:/i.test(address);
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return a !== 0 && a !== 10 && a !== 127 && a < 224 && !(a === 169 && b === 254)
    && !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || b === 0))
    && !(a === 100 && b >= 64 && b <= 127) && !(a === 198 && [18, 19, 51].includes(b))
    && !(a === 203 && b === 0);
}

/** Pin the request to a validated public address; do not follow image redirects. */
export function createMenuImageStore(directory) {
  const pending = new Map();
  async function download(source) {
    const url = new URL(source);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Invalid image URL.');
    const addresses = await lookup(url.hostname, { all: true });
    if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) throw new Error('Image host is not public.');
    const { address, family } = addresses[0];
    const { bytes, extension } = await new Promise((resolve, reject) => {
      const req = request(url, {
        signal: AbortSignal.timeout(10_000),
        lookup: (_host, options, done) => done(null, options.all ? [{ address, family }] : address, family),
        headers: { Accept: 'image/jpeg,image/png,image/webp', 'User-Agent': 'BiltPulse-PublicMenuResearch/1.0' },
      }, (response) => {
        const chunks = [];
        let size = 0;
        if (response.statusCode !== 200) { response.resume(); reject(new Error('Image unavailable.')); return; }
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > 3_000_000) { response.destroy(new Error('Image too large.')); return; }
          chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () => {
          const bytes = Buffer.concat(chunks);
          const extension = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'jpg'
            : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png'
              : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : null;
          if (!extension) { reject(new Error('Unsupported image.')); return; }
          resolve({ bytes, extension });
        });
      });
      req.on('error', reject);
      req.end();
    });
    await mkdir(directory, { recursive: true });
    const file = `${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
    await writeFile(join(directory, file), bytes);
    return `/menu-images/${file}`;
  }
  return (source) => {
    if (pending.has(source)) return pending.get(source);
    const task = download(source).finally(() => pending.delete(source));
    pending.set(source, task);
    return task;
  };
}
