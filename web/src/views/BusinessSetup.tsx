import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Clock3, MapPin, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const types = ['Café or bakery', 'Restaurant or bar', 'Grocery or retail', 'Other local business'];
const goals = [
  { name: 'Fill quiet hours', plan: 'Start with a weekday offer during the hour you want to fill.' },
  { name: 'Move extra inventory', plan: 'Try a short offer with an order limit that matches your remaining stock.' },
  { name: 'Bring in new customers', plan: 'Start with one popular item and an offer people can reach on foot.' },
];
type Business = { name: string; type: string; neighborhood: string; goal: (typeof goals)[number] };

export function BusinessSetup() {
  const [business, setBusiness] = useState<Business | null>(null);
  const [review, setReview] = useState(false);
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const neighborhood = String(form.get('neighborhood') ?? '').trim();
    const type = types.find((option) => option === form.get('type'));
    const goal = goals.find((option) => option.name === form.get('goal'));
    if (!name || !neighborhood || !type || !goal) {
      const field = event.currentTarget.querySelector<HTMLInputElement>(!name ? '#business-name' : '#business-neighborhood');
      field?.setCustomValidity('Please enter a value.');
      field?.reportValidity();
      return;
    }
    setBusiness({ name, neighborhood, type, goal });
    setReview(true);
  }

  return <main className="min-h-dvh bg-paper text-ink lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
    <div className="mx-auto flex w-full max-w-[670px] flex-col px-6 py-7 sm:px-12 lg:min-h-dvh lg:py-10">
      <a href="/?view=merchant" className="inline-flex w-fit items-center gap-2 text-[13px] font-medium text-slate hover:text-ink"><ArrowLeft className="size-4" aria-hidden /> Merchant workspace</a>
      <div className="my-auto py-10 sm:py-14">
        <p className="mb-4 flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-slate uppercase"><span className="size-1.5 rounded-full bg-ink" /> Business setup <span aria-hidden>·</span> Step {review ? 2 : 1} of 2</p>
        {review && business ? <SetupReview business={business} onEdit={() => setReview(false)} /> : <>
          <h1 className="max-w-[14ch] text-[42px] leading-[1.03] font-semibold tracking-[-0.055em] sm:text-[54px]">Set up your business</h1>
          <p className="mt-4 max-w-[42ch] text-[15px] text-slate">Tell us about your shop and what you want to improve. We’ll put together a starting plan.</p>
          <form onSubmit={prepare} className="mt-8 space-y-5">
            <div className="space-y-1.5"><label htmlFor="business-name" className="text-[13px] font-semibold">Business name</label><Input id="business-name" name="name" placeholder="e.g. Sunday Coffee" autoComplete="organization" defaultValue={business?.name} maxLength={80} required onInput={(event) => event.currentTarget.setCustomValidity('')} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><label htmlFor="business-type" className="text-[13px] font-semibold">Business type</label><select id="business-type" name="type" defaultValue={business?.type ?? ''} required className="h-10 w-full border border-rule bg-paper px-3 text-[14px]"><option value="" disabled>Choose a type</option>{types.map((type) => <option key={type}>{type}</option>)}</select></div>
              <div className="space-y-1.5"><label htmlFor="business-neighborhood" className="text-[13px] font-semibold">Neighborhood</label><Input id="business-neighborhood" name="neighborhood" placeholder="e.g. West Village" defaultValue={business?.neighborhood} maxLength={80} required onInput={(event) => event.currentTarget.setCustomValidity('')} /></div>
            </div>
            <fieldset className="space-y-2"><legend className="text-[13px] font-semibold">What’s your first goal?</legend>
              <div className="grid gap-2 sm:grid-cols-3">{goals.map(({ name }) => <label key={name} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-rule px-3 py-2 text-[13px] leading-tight hover:bg-mist has-checked:border-ink has-checked:bg-mist"><input type="radio" name="goal" value={name} defaultChecked={business?.goal.name === name} required className="shrink-0 accent-black" />{name}</label>)}</div>
            </fieldset>
            <Button type="submit" className="mt-1 h-11 w-full justify-between sm:w-auto sm:min-w-48">Build my setup <ArrowRight aria-hidden /></Button>
          </form>
        </>}
      </div>
      <p className="text-[12px] text-slate">Pulse for local businesses</p>
    </div>
    <aside className="relative overflow-hidden bg-ink px-6 py-10 text-paper sm:px-12 lg:flex lg:flex-col lg:justify-end lg:p-14" aria-label="About Pulse business setup">
      <div className="pointer-events-none absolute top-[-12%] right-[-18%] size-[min(75vw,620px)] rounded-full border border-white/15" aria-hidden><div className="absolute inset-[14%] rounded-full border border-white/20" /><div className="absolute inset-[29%] rounded-full border border-white/25" /><div className="absolute inset-[45%] rounded-full bg-white/20" /></div>
      <div className="relative max-w-[440px] lg:pt-36">
        <p className="mb-4 text-[11px] font-semibold tracking-[0.16em] text-fog uppercase">The local advantage</p>
        <h2 className="text-[34px] leading-[1.04] font-semibold tracking-[-0.045em] text-paper sm:text-[48px]">A reason to stop by.</h2>
        <div className="mt-7 grid gap-4 border-t border-white/20 pt-5 text-[13px] text-white/75 sm:grid-cols-2">
          <span className="flex items-center gap-2"><Clock3 className="size-4 shrink-0" aria-hidden /> Pick the right moment</span>
          <span className="flex items-center gap-2"><MapPin className="size-4 shrink-0" aria-hidden /> Reach people nearby</span>
        </div>
      </div>
    </aside>
  </main>;
}

function SetupReview({ business, onEdit }: { business: Business; onEdit: () => void }) {
  return <>
    <h1 tabIndex={-1} ref={(node) => { node?.focus(); }} className="text-[42px] leading-[1.03] font-semibold tracking-[-0.055em] focus:outline-none sm:text-[54px]">Your starting plan</h1>
    <div className="mt-7 overflow-hidden rounded-xl border border-rule shadow-lift">
      <div className="flex items-start gap-3 p-4 sm:p-5"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-mist"><Store className="size-4" aria-hidden /></span><div className="min-w-0"><h2 className="text-[17px] font-semibold wrap-break-word">{business.name}</h2><p className="text-[13px] text-slate wrap-break-word">{business.type} · {business.neighborhood}</p></div></div>
      <div className="border-t border-rule bg-mist/55 p-4 sm:p-5"><p className="flex items-center gap-2 text-[14px] font-semibold"><Check className="size-4" aria-hidden />{business.goal.name}</p><p className="mt-2 text-[14px] text-slate">{business.goal.plan}</p></div>
    </div>
    <p className="mt-4 text-[13px] text-slate">Review your plan before you set up an offer in the merchant workspace.</p>
    <div className="mt-5 flex flex-wrap gap-2"><Button variant="outline" onClick={onEdit}>Edit answers</Button><Button asChild><a href="/?view=merchant">Open merchant workspace <ArrowRight aria-hidden /></a></Button></div>
  </>;
}
