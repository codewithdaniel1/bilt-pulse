// shadcn/ui Calendar (react-day-picker v9), monochrome: ink for the chosen range, mist for the days between.
import * as React from 'react';
import { DayPicker } from 'react-day-picker';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Calendar({ className, classNames, showOutsideDays = true, ...props }: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('text-[13px] text-ink', className)}
      classNames={{
        months: 'relative flex flex-col gap-4 sm:flex-row',
        month: 'flex flex-col gap-3',
        month_caption: 'flex h-8 items-center justify-center text-[13px] font-semibold',
        nav: 'absolute inset-x-0 top-0 flex items-center justify-between',
        button_previous: 'grid size-8 place-items-center rounded-md! text-slate hover:bg-mist hover:text-ink disabled:opacity-30',
        button_next: 'grid size-8 place-items-center rounded-md! text-slate hover:bg-mist hover:text-ink disabled:opacity-30',
        month_grid: 'border-collapse',
        weekdays: 'flex',
        weekday: 'w-9 text-center text-[11px] font-medium text-slate',
        week: 'mt-1 flex',
        day: 'relative size-9 p-0 text-center tnum',
        day_button: 'size-9 rounded-md! text-[13px] hover:bg-mist focus-visible:ring-2 focus-visible:ring-ink',
        today: 'font-semibold underline decoration-fog underline-offset-4',
        selected: '',
        range_start: 'rounded-l-md bg-mist [&>button]:bg-ink [&>button]:text-paper [&>button]:hover:bg-ink',
        range_end: 'rounded-r-md bg-mist [&>button]:bg-ink [&>button]:text-paper [&>button]:hover:bg-ink',
        range_middle: 'bg-mist [&>button]:rounded-none!',
        outside: 'text-fog',
        disabled: 'text-fog opacity-50',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => orientation === 'left' ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />,
      }}
      {...props}
    />
  );
}
