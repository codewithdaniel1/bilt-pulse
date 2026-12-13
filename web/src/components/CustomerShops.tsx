import { Dialog } from 'radix-ui';
import { ArrowUpRight, MapPin, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { MerchantLocation } from '@/lib/api';

export type CustomerShop = MerchantLocation & { offers: number };
export function CustomerShops({ shops, selected, query = '', onSelect, onClose }: {
  shops: CustomerShop[]; selected: string | null; query?: string; onSelect: (id: string) => void; onClose: () => void;
}) {
  const shop = shops.find((item) => item.id === selected);
  const matching = shops.filter((item) => `${item.name} ${item.address}`.toLowerCase().includes(query.toLowerCase()));
  return <>
    {matching.length > 0 && <section className="border-b border-rule bg-paper px-5 py-4" aria-labelledby="neighborhood-shops-title">
      <h2 id="neighborhood-shops-title" className="text-[14px] font-semibold">Neighborhood shops</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {matching.map((item) => <button key={item.id} type="button" onClick={() => onSelect(item.id)} className="flex items-center gap-3 border border-brand-line bg-brand-soft/60 p-3 text-left hover:bg-brand-soft">
          {item.logo && <span className="size-11 shrink-0 rounded-md bg-paper bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(${item.logo})` }} aria-hidden />}
          <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-ink">{item.name}</span><span className="mt-1 block text-[12px] text-slate">{item.offers ? `${item.offers} offers available` : 'View shop · No offers right now'}</span></span>
        </button>)}
      </div>
    </section>}
    <Dialog.Root open={Boolean(shop)} onOpenChange={(open) => { if (!open) onClose(); }}>
      {shop && <Dialog.Portal>
        <Dialog.Overlay data-ui-motion="overlay" className="fixed inset-0 z-[210] bg-ink/40" />
        <Dialog.Content data-ui-motion="sheet" className="fixed inset-y-0 right-0 z-[211] w-full max-w-[560px] overflow-y-auto border-l border-rule bg-paper px-6 py-6 text-ink sm:px-8">
          <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close shop" className="ml-auto flex"><X className="size-5" /></Button></Dialog.Close>
          {shop.logo && <div className="mt-5 size-20 rounded-xl border border-rule bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(${shop.logo})` }} aria-hidden />}
          <Dialog.Title className="mt-6 text-[30px] font-bold tracking-[-0.03em]">{shop.name}</Dialog.Title>
          <Dialog.Description className="mt-2 text-[14px] text-slate">{shop.neighborhood}</Dialog.Description>
          <p className="mt-6 flex items-start gap-2 text-[14px] leading-relaxed"><MapPin className="mt-0.5 size-4 shrink-0" />{shop.address}</p>
          <div className="mt-7 border-y border-rule py-6"><h2 className="text-[16px] font-semibold">No available offers right now</h2><p className="mt-2 text-[14px] leading-relaxed text-slate">This shop is part of your neighborhood. Its discounts will appear here when the merchant publishes an available offer for your area.</p></div>
          {shop.mapUrl && <Button asChild className="mt-6"><a href={shop.mapUrl} target="_blank" rel="noopener noreferrer">View merchant listing<ArrowUpRight className="size-4" /></a></Button>}
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
  </>;
}
