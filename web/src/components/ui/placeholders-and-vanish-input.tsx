// Adapted from Aceternity UI "Placeholders And Vanish Input": rotating placeholders, and on submit the typed
// text breaks into particles that drift away. Rebuilt in the ink/paper palette and made controllable.
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUp } from 'lucide-react';
import { cn } from '@/lib/utils';

type Particle = { x: number; y: number; r: number; color: string };

export function PlaceholdersAndVanishInput({ placeholders, onSubmit, onFocus, onBlur, value, onValueChange, label, className, autoFocus }: {
  placeholders: string[]; onSubmit: (text: string) => void; onFocus?: () => void; onBlur?: () => void;
  value: string; onValueChange: (value: string) => void; label: string; className?: string; autoFocus?: boolean;
}) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [animating, setAnimating] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const particles = useRef<Particle[]>([]);

  useEffect(() => {
    if (placeholders.length < 2) return;
    const id = setInterval(() => { if (document.visibilityState === 'visible') setIndex((i) => (i + 1) % placeholders.length); }, 3200);
    return () => clearInterval(id);
  }, [placeholders.length]);

  const draw = useCallback(() => {
    const el = input.current;
    const c = canvas.current;
    if (!el || !c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    c.width = 800; c.height = 800;
    ctx.clearRect(0, 0, 800, 800);
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    ctx.font = `${size * 2}px ${style.fontFamily}`;
    ctx.fillStyle = '#000';
    ctx.fillText(el.value, 16, 40);
    const data = ctx.getImageData(0, 0, 800, 800).data;
    const out: Particle[] = [];
    for (let y = 0; y < 800; y += 2) for (let x = 0; x < 800; x += 2) {
      const i = (y * 800 + x) * 4;
      if (data[i + 3] > 0) out.push({ x, y, r: 1, color: `rgba(0, 0, 0, ${data[i + 3] / 255})` });
    }
    particles.current = out;
  }, []);

  function vanish(text: string) {
    if (reduced) { onValueChange(''); onSubmit(text); return; }
    setAnimating(true);
    draw();
    const maxX = particles.current.reduce((m, p) => Math.max(m, p.x), 0);
    let edge = maxX;
    const frame = () => {
      const ctx = canvas.current?.getContext('2d');
      if (!ctx) return;
      edge -= 8;
      ctx.clearRect(0, 0, 800, 800);
      const next: Particle[] = [];
      for (const p of particles.current) {
        if (p.x < edge) { next.push(p); continue; }
        if (p.r <= 0) continue;
        p.x += Math.random() > 0.5 ? 1 : -1;
        p.y += Math.random() > 0.5 ? 1 : -1;
        p.r -= 0.05 * Math.random();
        next.push(p);
      }
      particles.current = next;
      for (const p of next) {
        if (p.x > edge) { ctx.beginPath(); ctx.rect(p.x, p.y, p.r, p.r); ctx.fillStyle = p.color; ctx.strokeStyle = p.color; ctx.stroke(); }
        else { ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, 1, 1); }
      }
      if (next.length && edge > -20) requestAnimationFrame(frame);
      else { onValueChange(''); setAnimating(false); }
    };
    requestAnimationFrame(frame);
    onSubmit(text);
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = value.trim();
    if (!text || animating) return;
    vanish(text);
  }

  return (
    <form onSubmit={submit} className={cn('relative h-12 w-full overflow-hidden rounded-full bg-paper ring-1 ring-rule transition-shadow duration-200',
      'shadow-[0_1px_2px_rgb(0_0_0/0.06),0_10px_30px_-12px_rgb(0_0_0/0.35)] focus-within:ring-ink/40', className)}>
      <canvas ref={canvas} aria-hidden className={cn('pointer-events-none absolute top-[20%] left-2 origin-top-left scale-50 pr-20 sm:left-6', animating ? 'opacity-100' : 'opacity-0')} />
      <input ref={input} value={value} aria-label={label} disabled={animating} autoComplete="off" autoFocus={autoFocus}
        onChange={(e) => { if (!animating) onValueChange(e.target.value); }} onFocus={onFocus} onBlur={onBlur}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') submit(); }}
        className={cn('relative z-10 size-full rounded-full! border-none bg-transparent pr-14 pl-5 text-[14.5px] text-ink outline-none focus:ring-0 sm:pl-7', animating && 'text-transparent')} />
      <button type="submit" disabled={!value.trim() || animating} aria-label="Send"
        className="absolute top-1/2 right-2 z-20 grid size-8 -translate-y-1/2 place-items-center rounded-full! bg-ink text-paper transition-[background-color,opacity] duration-200 disabled:bg-mist disabled:text-fog">
        <ArrowUp className="size-4" aria-hidden />
      </button>
      <div className="pointer-events-none absolute inset-0 flex items-center rounded-full">
        <AnimatePresence mode="wait">
          {!value && <motion.p key={`p-${index}`} initial={{ y: 5, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -15, opacity: 0 }}
            transition={{ duration: 0.3, ease: 'linear' }} className="w-[calc(100%-4rem)] truncate pl-5 text-left text-[14.5px] text-slate sm:pl-7">
            {placeholders[index % Math.max(1, placeholders.length)]}
          </motion.p>}
        </AnimatePresence>
      </div>
    </form>
  );
}
