import { cn } from '@/lib/utils';

// Same-origin files load outside the JS bundle and render inside closed menus.
const sources = import.meta.glob('@/assets/photos/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const byKey = Object.fromEntries(Object.entries(sources).map(([path, url]) => [path.split('/').pop()!.replace('.webp', ''), url]));

export const hasPhoto = (key: string) => Object.hasOwn(byKey, key);

export function Photo({ id, alt, className }: { id: string; alt: string; className?: string }) {
  if (!hasPhoto(id)) return null;
  return <img src={byKey[id]} alt={alt} loading="lazy" decoding="async" className={cn('block bg-mist object-cover', className)} />;
}
