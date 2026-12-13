import { firstDayOfCurrentMonthISO, todayISO } from '@/lib/format';

interface Props {
  startDate: string;
  endDate: string;
  onStartChange: (v: string) => void;
  onEndChange: (v: string) => void;
}

// Validates inclusive date inputs and applies a consistent half-open
// datetime interval for dated records (FR-DASH-07, FR-RPT-05).
export function validateDateRange(start: string, end: string): string | null {
  if (!start || !end) return 'Both a start and end date are required.';
  if (isNaN(Date.parse(start)) || isNaN(Date.parse(end))) return 'Dates must be valid calendar dates.';
  if (start > end) return 'The start date must be on or before the end date.';
  return null;
}

// Returns [gte, lt) ISO timestamps for a half-open interval on date fields.
export function dateRangeInterval(start: string, end: string): { gte: string; lt: string } {
  const endDt = new Date(end + 'T00:00:00Z');
  endDt.setUTCDate(endDt.getUTCDate() + 1);
  return { gte: start, lt: endDt.toISOString().slice(0, 10) };
}

export default function DateRangeFilter({ startDate, endDate, onStartChange, onEndChange }: Props) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div>
        <label htmlFor="dr-start" className="block text-xs font-medium text-slate-500 mb-1">From</label>
        <input
          id="dr-start"
          type="date"
          value={startDate}
          max={todayISO()}
          onChange={(e) => onStartChange(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
        />
      </div>
      <div>
        <label htmlFor="dr-end" className="block text-xs font-medium text-slate-500 mb-1">To</label>
        <input
          id="dr-end"
          type="date"
          value={endDate}
          max={todayISO()}
          onChange={(e) => onEndChange(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
        />
      </div>
      <button
        type="button"
        onClick={() => { onStartChange(firstDayOfCurrentMonthISO()); onEndChange(todayISO()); }}
        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
      >
        This month
      </button>
    </div>
  );
}
