import { cn } from '@/lib/utils';

export function BiltMark({ className, label }: { className?: string; label?: string }) {
  return <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label} className={cn('grid size-9 shrink-0 place-items-center rounded-md bg-ink text-[18px] text-paper', className)}>
    <span className="grid size-[72%] grid-rows-3 border-[0.11em] border-current">
      <span className="grid grid-cols-[1fr_2.8fr] border-b-[0.11em] border-current"><span className="border-r-[0.11em] border-current" /></span>
      <span className="grid grid-cols-[2.8fr_1fr] border-b-[0.11em] border-current"><span className="border-r-[0.11em] border-current" /></span>
      <span className="grid grid-cols-[1.35fr_2.45fr]"><span className="border-r-[0.11em] border-current" /></span>
    </span>
  </span>;
}
