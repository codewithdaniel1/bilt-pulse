import { useState } from 'react';
import { CalendarDays, ChevronDown, Clock3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export function ScheduleStartPicker({ value, invalid, onChange }: {
  value: string; invalid: boolean; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [day, time = ''] = value.split('T');
  const selected = day ? new Date(`${day}T12:00`) : undefined;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const chooseDate = (date: Date) => {
    const nextDay = localDay(date);
    const nextQuarter = new Date(Math.ceil((Date.now() + 1) / 900_000) * 900_000);
    const suggested = nextDay !== localDay(today) ? '12:00'
      : localDay(nextQuarter) === nextDay ? `${pad(nextQuarter.getHours())}:${pad(nextQuarter.getMinutes())}` : '';
    onChange(`${nextDay}T${time && Date.parse(`${nextDay}T${time}`) > Date.now() ? time : suggested}`);
    setOpen(false);
  };
  return <div className="mt-3 rounded-xl border border-rule bg-mist/50 p-3">
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-1.5">
        <span id="offer-day-label" className="text-[13px] font-semibold text-ink">Start date</span>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" aria-labelledby="offer-day-label offer-day-value" className="h-11 w-full justify-start gap-2 bg-paper px-3 text-left font-medium">
              <CalendarDays aria-hidden className="text-slate" /><span id="offer-day-value" className="min-w-0 flex-1 truncate">{selected ? dateLabel.format(selected) : 'Choose a date'}</span><ChevronDown aria-hidden className="text-slate" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" collisionPadding={10} aria-label="Choose a start date" className="w-auto" onOpenAutoFocus={(event) => event.preventDefault()}>
            <Calendar mode="single" required selected={selected} onSelect={chooseDate} autoFocus defaultMonth={selected ?? today} startMonth={today}
              disabled={{ before: today }} showOutsideDays={false} classNames={{ selected: '[&>button]:bg-ink [&>button]:text-paper [&>button]:hover:bg-ink' }} />
          </PopoverContent>
        </Popover>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="offer-start-time" className="text-[13px] font-semibold text-ink">Start time</label>
        <div className="relative">
          <Clock3 aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
          <Input id="offer-start-time" type="time" disabled={!day} value={time} aria-invalid={invalid} aria-describedby={invalid ? 'offer-start-error' : undefined}
            className="h-11 bg-paper pl-9" onChange={(event) => onChange(`${day}T${event.target.value}`)} />
        </div>
      </div>
    </div>
    {invalid && <p id="offer-start-error" className="mt-2 text-[12px] text-slate">{time ? 'Choose a future date and time.' : 'Choose a start time.'}</p>}
  </div>;
}
