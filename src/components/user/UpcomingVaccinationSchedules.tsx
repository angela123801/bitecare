import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { formatDate, cn, getErrorMessage } from '@/lib/utils';
import type { VaccinationRecord } from '@/types';
import {
  Loader2, Syringe, CalendarDays, MapPin, ChevronRight, AlarmClock, Inbox,
} from 'lucide-react';

/**
 * A resident's own upcoming vaccination schedule. Rows are fetched through
 * the signed-in patient's user id and the database's row-level security, so
 * no other patient's records can ever reach this component.
 */

interface ScheduleRow {
  id: string;
  dose_label: string;
  dose_number: number;
  vaccine_type: string;
  scheduled_date: string;
  status: VaccinationRecord['status'];
  facility_name: string | null;
}

const UPCOMING_LIMIT = 6;

type DisplayStatus = 'scheduled' | 'due_today' | 'overdue' | 'completed' | 'rescheduled';

const STATUS_STYLE: Record<DisplayStatus, string> = {
  scheduled: 'bg-primary-100 text-primary-800',
  due_today: 'bg-warning-100 text-warning-800',
  overdue: 'bg-danger-100 text-danger-800',
  completed: 'bg-success-100 text-success-800',
  rescheduled: 'bg-warning-100 text-warning-800',
};

const STATUS_LABEL: Record<DisplayStatus, string> = {
  scheduled: 'Scheduled',
  due_today: 'Due Today',
  overdue: 'Overdue',
  completed: 'Completed',
  rescheduled: 'Rescheduled',
};

function displayStatus(row: ScheduleRow): DisplayStatus {
  if (row.status === 'completed') return 'completed';
  const today = new Date().toISOString().split('T')[0];
  if (row.scheduled_date < today || row.status === 'missed') return 'overdue';
  if (row.scheduled_date === today) return 'due_today';
  return row.status === 'rescheduled' ? 'rescheduled' : 'scheduled';
}

export default function UpcomingVaccinationSchedules() {
  const { user } = useAuth();
  const [rows, setRows] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      // Scoped to the authenticated patient's own reports; the database's
      // SELECT policy on vaccination_records independently restricts rows to
      // the same set, so this is defense in depth, not the only gate.
      const { data, error: err } = await supabase
        .from('vaccination_records')
        .select('id, dose_label, dose_number, vaccine_type, scheduled_date, status, report:bite_reports!inner(id, assigned_facility_id)')
        .eq('bite_reports.reporter_id', user!.id)
        .order('scheduled_date', { ascending: true });

      if (cancelled) return;
      if (err) {
        setError(getErrorMessage(err, 'Unable to load your vaccination schedules.'));
        setRows([]);
        setLoading(false);
        return;
      }

      const records = (data as unknown as (VaccinationRecord & { report: { assigned_facility_id: string | null } | null })[]) ?? [];

      // Resolve the assigned ABC Center for each schedule. The facilities
      // table is public-readable for approved, active centers; anything not
      // resolvable just shows a dash.
      const facilityIds = Array.from(
        new Set(records.map((r) => r.report?.assigned_facility_id).filter((v): v is string => !!v)),
      );
      const nameById = new Map<string, string>();
      if (facilityIds.length > 0) {
        const { data: facilities } = await supabase
          .from('healthcare_facilities')
          .select('id, name')
          .in('id', facilityIds);
        for (const f of (facilities as { id: string; name: string }[]) ?? []) nameById.set(f.id, f.name);
      }

      const mapped: ScheduleRow[] = records.map((r) => ({
        id: r.id,
        dose_label: r.dose_label,
        dose_number: r.dose_number,
        vaccine_type: r.vaccine_type,
        scheduled_date: r.scheduled_date,
        status: r.status,
        facility_name: r.report?.assigned_facility_id ? nameById.get(r.report.assigned_facility_id) ?? null : null,
      }));

      // Nearest upcoming first; completed doses trail behind, newest first.
      const active = mapped.filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
      const done = mapped.filter((r) => r.status === 'completed').reverse();
      setRows([...active, ...done].slice(0, UPCOMING_LIMIT));
      setLoading(false);
    }

    load();

    // Health Worker schedule changes (create, reschedule, complete) arrive
    // over Realtime and refresh the list without a page reload. Realtime
    // enforces the same row-level security, so only this patient's records
    // trigger events.
    const channel = supabase
      .channel('resident-vaccination-schedules')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vaccination_records' }, () => load())
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [user]);

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold text-gray-900">Upcoming Vaccination Schedules</h2>
        <Link to="/my-vaccinations" className="text-sm font-medium text-primary-600 hover:text-primary-700 flex items-center gap-1">
          View all <ChevronRight className="w-4 h-4" />
        </Link>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm">{error}</div>
      )}

      {!error && rows.length === 0 && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
          <div className="flex flex-col items-center justify-center py-10 text-gray-400">
            <Inbox className="w-10 h-10 mb-2" />
            <p className="text-sm">No upcoming vaccination schedules yet.</p>
            <p className="text-xs text-gray-400 mt-1">
              Your schedule will appear here once your treatment plan is created at an ABC Center.
            </p>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-100">
          {rows.map((row) => {
            const status = displayStatus(row);
            const highlight =
              status === 'overdue'
                ? 'border-l-4 border-l-danger-500'
                : status === 'due_today'
                  ? 'border-l-4 border-l-warning-500'
                  : 'border-l-4 border-l-transparent';
            return (
              <Link
                key={row.id}
                to="/my-vaccinations"
                className={cn('flex flex-wrap items-center gap-3 py-3 px-4 hover:bg-gray-50 transition-colors', highlight)}
              >
                <div className="w-9 h-9 rounded-lg bg-primary-50 text-primary-600 flex items-center justify-center flex-shrink-0">
                  <Syringe className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {row.dose_label || `Dose ${row.dose_number}`} — {row.vaccine_type}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-xs text-gray-500">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="w-3 h-3" /> {formatDate(row.scheduled_date)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {row.facility_name ?? 'ABC Center to be confirmed'}
                    </span>
                  </div>
                </div>
                <span
                  className={cn(
                    'text-xs font-medium px-2.5 py-1 rounded-full whitespace-nowrap flex-shrink-0 inline-flex items-center gap-1',
                    STATUS_STYLE[status],
                  )}
                >
                  {(status === 'overdue' || status === 'due_today') && <AlarmClock className="w-3 h-3" />}
                  {STATUS_LABEL[status]}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
