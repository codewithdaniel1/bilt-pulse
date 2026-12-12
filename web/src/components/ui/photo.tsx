// Bundled photos drawn on a canvas. The server's security policy only allows images from its own
// origin, so photos ship inside app.js and are decoded here instead of being loaded by URL.
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

const sources = import.meta.glob('@/assets/photos/*.webp', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
const byKey = Object.fromEntries(Object.entries(sources).map(([path, url]) => [path.split('/').pop()!.replace('.webp', ''), url]));
const bitmaps = new Map<string, Promise<ImageBitmap>>();

export const hasPhoto = (key: string) => key in byKey;

function decode(key: string) {
  let bitmap = bitmaps.get(key);
  if (!bitmap) {
    const base64 = byKey[key].slice(byKey[key].indexOf(',') + 1);
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    bitmap = createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
    bitmaps.set(key, bitmap);
  }
  return bitmap;
}

/** Fills its box like background-size: cover. `alt` describes the photo for screen readers. */
export function Photo({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!hasPhoto(id)) return;
    let alive = true;
    void decode(id).then((image) => {
      const el = canvas.current;
      if (!alive || !el) return;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(el.clientWidth * scale)), h = Math.max(1, Math.round(el.clientHeight * scale));
      el.width = w; el.height = h;
      const ratio = Math.max(w / image.width, h / image.height);
      const dw = image.width * ratio, dh = image.height * ratio;
      el.getContext('2d')?.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
    });
    return () => { alive = false; };
  }, [id]);
  if (!hasPhoto(id)) return null;
  return <canvas ref={canvas} role="img" aria-label={alt} className={cn('block bg-mist', className)} />;
}
