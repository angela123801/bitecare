import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, cn } from '@/lib/utils';
import {
  Loader2, BarChart3, CalendarDays, TrendingUp, Inbox, AlertTriangle, ChevronRight,
} from 'lucide-react';

/**
 * Barangay Bite Report Analytics for the Super Admin dashboard. Counts real
 * bite reports by their recorded incident barangay across ALL Bacolod City
 * barangays (zero-report barangays included). No patient details are loaded
 * — the query fetches barangay ids only, and row-level security applies.
 */

type Period = 'today' | 'week' | 'month' | 'year' | 'custom';

interface BarangayCount {
  id: string;
  name: string;
  count: number;
}

const PERIOD_LABELS: Record<Exclude<Period, 'custom'>, string> = {
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  year: 'This Year',
};

function todayISO() {
  return new Date().toISOString().split('T')[0];
}

function startOfWeekISO() {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Monday-based week
  d.setDate(d.getDate() - day);
  return d.toISOString().split('T')[0];
}

function startOfMonthISO() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0];
}

function startOfYearISO() {
  return new Date(new Date().getFullYear(), 0, 1).toISOString().split('T')[0];
}

/** Half-open [start, end) ISO timestamp range for the chosen period. */
function rangeFor(period: Period, customFrom: string, customTo: string): { start?: string; end?: string; label: string } {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowISO = tomorrow.toISOString().split('T')[0];

  switch (period) {
    case 'today':
      return { start: todayISO(), end: tomorrowISO, label: PERIOD_LABELS.today };
    case 'week':
      return { start: startOfWeekISO(), end: tomorrowISO, label: PERIOD_LABELS.week };
    case 'month':
      return { start: startOfMonthISO(), end: tomorrowISO, label: PERIOD_LABELS.month };
    case 'year':
      return { start: startOfYearISO(), end: tomorrowISO, label: PERIOD_LABELS.year };
    case 'custom': {
      // `to` is inclusive, so the range ends at the start of the next day.
      const endDate = customTo ? new Date(customTo) : null;
      if (endDate) endDate.setDate(endDate.getDate() + 1);
      return {
        start: customFrom || undefined,
        end: endDate ? endDate.toISOString().split('T')[0] : undefined,
        label: customFrom && customTo ? `${customFrom} to ${customTo}` : 'Custom range (incomplete)',
      };
    }
  }
}

export default function BarangayBiteAnalytics() {
  const [period, setPeriod] = useState<Period>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [barangays, setBarangays] = useState<{ id: string; name: string }[]>([]);
  const [barangaysError, setBarangaysError] = useState('');
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [unspecified, setUnspecified] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestSeq = useRef(0);

  const { start, end, label: periodLabel } = rangeFor(period, customFrom, customTo);

  useEffect(() => {
    let cancelled = false;
    supabase.from('barangays').select('id, name').order('name').then(({ data, error: err }) => {
      if (cancelled) return;
      if (err) setBarangaysError(getErrorMessage(err, 'Unable to load the barangay list.'));
      else setBarangays((data as { id: string; name: string }[]) ?? []);
    });
    return () => { cancelled = true; };
  }, []);

  const loadCounts = useCallback(async () => {
    // Sequence guard: a slow earlier response must never overwrite the
    // results of a newer one (stale cached results / duplicate races).
    const seq = ++requestSeq.current;
    setLoading(true);
    setError('');
    // Barangay ids only — no patient names, contacts or medical details.
    let query = supabase.from('bite_reports').select('incident_barangay_id');
    if (start) query = query.gte('created_at', `${start}T00:00:00.000Z`);
    if (end) query = query.lt('created_at', `${end}T00:00:00.000Z`);

    let data: { incident_barangay_id: string | null }[] | null = null;
    let err: { message: string } | null = null;
    try {
      ({ data, error: err } = await query.limit(50000));
    } catch (e) {
      // A network failure must never leave the spinner up forever.
      err = { message: getErrorMessage(e, 'Network error while loading analytics.') };
    }
    if (seq !== requestSeq.current) return;
    if (err) {
      setError(getErrorMessage(err, 'Unable to load bite report analytics.'));
      setCounts(new Map());
      setUnspecified(0);
      setLoading(false);
      return;
    }

    // One row per report — a report is counted once, under its recorded
    // incident barangay (not the patient's current address).
    const next = new Map<string, number>();
    let missing = 0;
    for (const r of (data as { incident_barangay_id: string | null }[]) ?? []) {
      if (r.incident_barangay_id) next.set(r.incident_barangay_id, (next.get(r.incident_barangay_id) ?? 0) + 1);
      else missing += 1;
    }
    setCounts(next);
    setUnspecified(missing);
    setLoading(false);
  }, [start, end]);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  // Newly submitted reports refresh the graph live (bite_reports is on
  // Supabase Realtime; row-level security scopes the events).
  useEffect(() => {
    const channel = supabase
      .channel('barangay-bite-analytics')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bite_reports' }, () => loadCounts())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadCounts]);

  const rows: BarangayCount[] = useMemo(
    () => barangays.map((b) => ({ ...b, count: counts.get(b.id) ?? 0 })),
    [barangays, counts],
  );

  const total = counts.size >= 0 ? rows.reduce((sum, r) => sum + r.count, 0) + unspecified : 0;
  const top = rows.reduce<BarangayCount | null>((best, r) => (r.count > 0 && (!best || r.count > best.count) ? r : best), null);
  const max = rows.reduce((m, r) => Math.max(m, r.count), 0);

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-primary-600" /> Barangay Bite Report Analytics
          </h2>
          <p className="text-sm text-gray-500 mt-0.5">Reported cases per Bacolod City barangay · {periodLabel}</p>
        </div>
        <Link to="/admin/reports" className="text-sm font-medium text-primary-600 hover:text-primary-700 flex items-center gap-1 self-start">
          View all reports <ChevronRight className="w-4 h-4" />
        </Link>
      </div>

      {/* Period filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {(['today', 'week', 'month', 'year'] as const).map((p) => (
          <button
            key={p}
            onClick={() => setPeriod(p)}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
              period === p
                ? 'bg-primary-600 text-white border-primary-600'
                : 'bg-white text-gray-600 border-gray-200 hover:border-primary-300',
            )}
          >
            {PERIOD_LABELS[p]}
          </button>
        ))}
        <button
          onClick={() => setPeriod('custom')}
          className={cn(
            'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
            period === 'custom'
              ? 'bg-primary-600 text-white border-primary-600'
              : 'bg-white text-gray-600 border-gray-200 hover:border-primary-300',
          )}
        >
          Custom Range
        </button>
        {period === 'custom' && (
          <span className="flex items-center gap-2 text-xs text-gray-500">
            <input
              type="date"
              value={customFrom}
              max={customTo || todayISO()}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="input-field py-1.5 text-xs w-auto"
              aria-label="From date"
            />
            to
            <input
              type="date"
              value={customTo}
              min={customFrom}
              onChange={(e) => setCustomTo(e.target.value)}
              className="input-field py-1.5 text-xs w-auto"
              aria-label="To date"
            />
          </span>
        )}
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Total reported cases</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{loading ? '—' : total}</p>
          <p className="text-xs text-gray-400 mt-0.5">{periodLabel}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5" /> Most affected barangay
          </p>
          <p className="text-2xl font-bold text-gray-900 mt-1 truncate">
            {loading ? '—' : top ? top.name : 'None yet'}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">{top ? `${top.count} case${top.count === 1 ? '' : 's'}` : 'No cases in this period'}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Barangays</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{rows.length}</p>
          <p className="text-xs text-gray-400 mt-0.5">{unspecified > 0 ? `${unspecified} report${unspecified === 1 ? '' : 's'} without a recorded barangay` : 'All reports have a recorded barangay'}</p>
        </div>
      </div>

      {error || barangaysError ? (
        <div className="p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm flex items-start gap-2 mb-4">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> {error || barangaysError}
        </div>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
        </div>
      ) : total === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
          <div className="flex flex-col items-center justify-center py-10 text-gray-400">
            <Inbox className="w-10 h-10 mb-2" />
            <p className="text-sm">No bite reports recorded in this period.</p>
            <p className="text-xs text-gray-400 mt-1">Try a wider date range.</p>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <div className="space-y-1.5">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center gap-3">
                <span className="w-28 sm:w-40 text-xs text-gray-600 text-right truncate flex-shrink-0" title={r.name}>
                  {r.name}
                </span>
                <div className="flex-1 h-6 rounded-md bg-gray-100 overflow-hidden">
                  <div
                    className={cn('h-full rounded-md transition-all duration-500', r.count > 0 ? 'bg-primary-500' : '')}
                    style={{ width: `${max > 0 && r.count > 0 ? Math.max((r.count / max) * 100, 3) : 0}%` }}
                  />
                </div>
                <span className={cn('w-10 text-xs text-right flex-shrink-0', r.count > 0 ? 'font-semibold text-gray-900' : 'text-gray-300')}>
                  {r.count}
                </span>
              </div>
            ))}
            {unspecified > 0 && (
              <div className="flex items-center gap-3 pt-1 border-t border-gray-100 mt-2">
                <span className="w-28 sm:w-40 text-xs text-gray-400 text-right truncate flex-shrink-0">No barangay set</span>
                <div className="flex-1 h-6 rounded-md bg-gray-100 overflow-hidden">
                  <div
                    className="h-full rounded-md bg-gray-300 transition-all duration-500"
                    style={{ width: `${max > 0 ? Math.max((unspecified / max) * 100, 3) : 0}%` }}
                  />
                </div>
                <span className="w-10 text-xs text-right font-semibold text-gray-500 flex-shrink-0">{unspecified}</span>
              </div>
            )}
          </div>
          <p className="flex items-center gap-1.5 text-xs text-gray-400 mt-3">
            <CalendarDays className="w-3.5 h-3.5" />
            Counts use each report's recorded incident barangay. Patient names and contact details are never shown here.
          </p>
        </div>
      )}
    </div>
  );
}
