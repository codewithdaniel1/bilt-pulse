// Adapted from Aceternity UI's 3d-card-demo registry for merchant sales metrics.
import { DollarSign, Receipt, ShoppingBag, Wallet } from 'lucide-react';
import { CardBody, CardContainer, CardItem } from '@/components/ui/3d-card';
import { cn } from '@/lib/utils';

const tones = {
  revenue: { Icon: DollarSign, badge: 'bg-teal-50 text-teal-700 ring-teal-600/10', glow: 'bg-teal-500/5' },
  profit: { Icon: Wallet, badge: 'bg-indigo-50 text-indigo-600 ring-indigo-500/10', glow: 'bg-indigo-500/5' },
  orders: { Icon: ShoppingBag, badge: 'bg-amber-50 text-amber-700 ring-amber-600/10', glow: 'bg-amber-500/5' },
  ticket: { Icon: Receipt, badge: 'bg-rose-50 text-rose-600 ring-rose-500/10', glow: 'bg-rose-500/5' },
};

export default function ThreeDCardDemo({ label, value, detail, tone }: {
  label: string; value: string; detail?: string; tone: keyof typeof tones;
}) {
  const { Icon, badge, glow } = tones[tone];
  return <CardContainer containerClassName="h-full w-full py-0" className="h-full w-full">
    <CardBody className="group/metric relative h-full min-h-[196px] w-full rounded-[20px] border border-rule bg-paper p-5 shadow-[0_2px_4px_rgb(0_0_0/0.02),0_12px_30px_-24px_rgb(0_0_0/0.2)] sm:p-6">
      <div aria-hidden className={cn('pointer-events-none absolute inset-x-5 bottom-0 h-20 rounded-t-[80px] blur-2xl', glow)} />
      <CardItem translateZ={28} aria-hidden className={cn('mb-5 grid size-10 place-items-center rounded-xl ring-1 ring-inset', badge)}>
        <Icon className="size-5" strokeWidth={1.7} />
      </CardItem>
      <dl className="relative">
        <CardItem as="dt" translateZ={20} className="text-[13px] font-medium text-slate">{label}</CardItem>
        <CardItem as="dd" translateZ={44} className="mt-1.5 max-w-full text-[clamp(1.5rem,2.3vw,2.25rem)] leading-tight font-semibold tracking-[-0.045em] text-ink tnum">{value}</CardItem>
        <CardItem as="dd" translateZ={16} className="mt-3 min-h-4 text-[12px] leading-relaxed text-slate">{detail ?? (tone === 'orders' ? 'Transactions in this period' : 'Average revenue per order')}</CardItem>
      </dl>
    </CardBody>
  </CardContainer>;
}
