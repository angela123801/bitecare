import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { REPORT_STATUS_LABELS, REPORT_STATUS_COLORS, SEVERITY_LABELS, SEVERITY_COLORS, ANIMAL_TYPE_LABELS } from '@/config/constants';
import { formatDate, formatDateTime, getErrorMessage, reportReference } from '@/lib/utils';
import type { BiteReport, HealthcareFacility, Profile } from '@/types';
import { Search, Loader2, Filter, ChevronLeft, ChevronRight, Inbox, Eye, Building2, MapPin, Archive, ArchiveRestore, X, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;

type BarangayGroup = { barangayId: string | null; name: string; count: number };

/**
 * Super Admin view: reports grouped by Bacolod City barangay (summary cards
 * with counts, plus a barangay filter). Counts come from a single grouped
 * count query over the reports the Super Admin can already see — no sample
 * data, and barangays with no reports never appear.
 */
function useBarangayGroups(active: boolean, facilityFilter: string, statusFilter: string, search: string) {
  const [groups, setGroups] = useState<BarangayGroup[]>([]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      // Distinct barangays for the visible set of reports.
      let q = supabase.from('bite_reports').select('incident_barangay_id, patient_barangay_id').eq('is_archived', false);
      if (statusFilter !== 'all') q = q.eq('status', statusFilter);
      if (facilityFilter !== 'all') q = q.eq('assigned_facility_id', facilityFilter);
      if (search) q = q.ilike('patient_name', `%${search}%`);
      const { data, error: err } = await q.limit(2000);
      if (cancelled || err) { if (!cancelled) setGroups([]); return; }

      const rows = (data as { incident_barangay_id: string | null; patient_barangay_id: string | null }[]) ?? [];
      const counts = new Map<string, number>();
      for (const r of rows) {
        const key = r.incident_barangay_id ?? r.patient_barangay_id ?? 'none';
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const idList = Array.from(counts.keys()).filter((k) => k !== 'none');
      const nameById = new Map<string, string>();
      if (idList.length > 0) {
        const { data: brgys } = await supabase.from('barangays').select('id, name').in('id', idList);
        for (const b of (brgys as { id: string; name: string }[]) ?? []) nameById.set(b.id, b.name);
      }
      if (cancelled) return;
      setGroups(
        Array.from(counts.entries())
          .map(([barangayId, count]) => ({
            barangayId: barangayId === 'none' ? null : barangayId,
            name: barangayId === 'none' ? 'Unspecified location' : nameById.get(barangayId) ?? 'Unknown barangay',
            count,
          }))
          .sort((a, b) => b.count - a.count),
      );
    })();
    return () => { cancelled = true; };
  }, [active, facilityFilter, statusFilter, search]);

  return groups;
}

interface AllReportsPageProps {
  /** Base path for a case's detail page, so each role stays within its own route. */
  detailPath?: string;
  title?: string;
}

export default function AllReportsPage({ detailPath = '/admin/reports', title = 'Bite Reports' }: AllReportsPageProps) {
  const { profile } = useAuth();
  const isSuperAdmin = profile?.role === 'super_admin';
  const [reports, setReports] = useState<BiteReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [facilityFilter, setFacilityFilter] = useState<string>('all');
  const [facilities, setFacilities] = useState<HealthcareFacility[]>([]);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [error, setError] = useState('');
  const [barangayFilter, setBarangayFilter] = useState<string>('all');
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [archiveTarget, setArchiveTarget] = useState<BiteReport | null>(null);
  const [archiveNote, setArchiveNote] = useState('');
  const [archiving, setArchiving] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [archiverNames, setArchiverNames] = useState<Record<string, string>>({});

  async function confirmArchive() {
    if (!archiveTarget || archiving) return;
    setArchiving(true);
    setError('');
    const { error: rpcErr } = await supabase.rpc('archive_bite_report', {
      p_report_id: archiveTarget.id,
      p_archived: true,
    });
    if (rpcErr) {
      setError(getErrorMessage(rpcErr, 'The report could not be archived.'));
    } else {
      setArchiveNote(
        `${archiveTarget.patient_name}'s report was moved to Archived Reports. All records, attachments and histories are preserved and it can be restored anytime.`,
      );
      setArchiveTarget(null);
      fetchReports();
    }
    setArchiving(false);
  }

  async function restoreReport(r: BiteReport) {
    setRestoringId(r.id);
    setError('');
    const { error: rpcErr } = await supabase.rpc('archive_bite_report', {
      p_report_id: r.id,
      p_archived: false,
    });
    if (rpcErr) {
      setError(getErrorMessage(rpcErr, 'The report could not be restored.'));
    } else {
      setArchiveNote(`${r.patient_name}'s report was restored to the active reports list.`);
      fetchReports();
    }
    setRestoringId(null);
  }

  useEffect(() => {
    fetchReports();
  }, [page, statusFilter, facilityFilter, search, barangayFilter, view]);

  // Super Admin's centralized monitoring filter: every facility, or one
  // facility at a time. Facility Administrators and Health Workers only ever
  // see their own facility's rows (enforced by the database), so the filter
  // would be meaningless for them and is hidden.
  useEffect(() => {
    if (!isSuperAdmin) return;
    supabase.from('approved_abc_facilities').select('id, name').order('name').then(({ data }) => {
      setFacilities((data as HealthcareFacility[]) ?? []);
    });
  }, [isSuperAdmin]);

  // Debounce the search box so we query once the user pauses typing.
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(0); }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  async function fetchReports() {
    setLoading(true);
    setError('');
    let query = supabase
      .from('bite_reports')
      .select('*, reporter:profiles!bite_reports_reporter_id_fkey(full_name, email), assigned_facility:healthcare_facilities(id, name)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

    // The active list never shows archived rows; the archived view shows
    // only archived ones. Both are plain database filters — nothing hidden
    // in the frontend.
    if (view === 'archived') query = query.eq('is_archived', true);
    else query = query.eq('is_archived', false);
    if (statusFilter !== 'all') query = query.eq('status', statusFilter);
    if (search) query = query.ilike('patient_name', `%${search}%`);
    if (facilityFilter !== 'all') query = query.eq('assigned_facility_id', facilityFilter);
    if (barangayFilter !== 'all') {
      if (barangayFilter === 'none') query = query.or('incident_barangay_id.is.null,patient_barangay_id.is.null');
      else query = query.or(`incident_barangay_id.eq.${barangayFilter},patient_barangay_id.eq.${barangayFilter}`);
    }

    const { data, count, error: err } = await query;
    if (err) { setError(getErrorMessage(err, 'Unable to load reports.')); setReports([]); setTotal(0); }
    else { setReports((data as unknown as BiteReport[]) ?? []); setTotal(count ?? 0); }

    // Who archived the visible rows (shown in the archived view).
    const archiverIds = Array.from(new Set(
      ((data ?? []) as unknown as { archived_by: string | null }[])
        .map((r) => r.archived_by).filter((x): x is string => !!x),
    ));
    if (archiverIds.length > 0) {
      const { data: people } = await supabase.from('profiles').select('id, full_name').in('id', archiverIds);
      setArchiverNames(Object.fromEntries(((people ?? []) as Profile[]).map((p) => [p.id, p.full_name])));
    } else {
      setArchiverNames({});
    }
    setLoading(false);
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const barangayGroups = useBarangayGroups(isSuperAdmin && view === 'active', facilityFilter, statusFilter, search);
  const activeBrgyName =
    barangayFilter === 'all' ? '' : barangayFilter === 'none' ? 'Unspecified location' : barangayGroups.find((g) => g.barangayId === barangayFilter)?.name ?? '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          <p className="text-sm text-gray-500 mt-1">{total} {view === 'active' ? 'active' : 'archived'} reports</p>
        </div>
        {isSuperAdmin && (
          <div className="flex gap-2">
            <button
              onClick={() => { setView('active'); setPage(0); }}
              className={cn(
                'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                view === 'active' ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50',
              )}
            >
              <Inbox className="w-4 h-4" /> Active Reports
            </button>
            <button
              onClick={() => { setView('archived'); setPage(0); }}
              className={cn(
                'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                view === 'archived' ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50',
              )}
            >
              <Archive className="w-4 h-4" /> Archived Reports
            </button>
          </div>
        )}
      </div>

      {isSuperAdmin && view === 'active' && (
        <div className="p-3 rounded-xl bg-primary-50 border border-primary-200 text-primary-800 flex items-start gap-3">
          <Eye className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">View-only mode</p>
            <p className="text-sm mt-0.5">
              You can open, search and review every bite report. Case updates and assignment are performed by Admins and
              Health Workers. Use Archive to move a report out of the active lists — nothing is ever deleted.
            </p>
          </div>
        </div>
      )}

      {isSuperAdmin && barangayGroups.length > 0 && (
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
            <MapPin className="w-4 h-4" /> Cases by barangay
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => { setBarangayFilter('all'); setPage(0); }}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                barangayFilter === 'all'
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-primary-300',
              )}
            >
              All barangays
            </button>
            {barangayGroups.map((g) => (
              <button
                key={g.barangayId ?? 'none'}
                onClick={() => { setBarangayFilter(g.barangayId ?? 'none'); setPage(0); }}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                  barangayFilter === (g.barangayId ?? 'none')
                    ? 'bg-primary-600 text-white border-primary-600'
                    : 'bg-white text-gray-600 border-gray-200 hover:border-primary-300',
                )}
              >
                {g.name}
                <span className={cn('ml-1.5', barangayFilter === (g.barangayId ?? 'none') ? 'text-primary-100' : 'text-primary-600 font-semibold')}>
                  {g.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {isSuperAdmin && barangayFilter !== 'all' && (
        <p className="text-sm text-gray-500 -mt-2">
          Showing cases for <span className="font-medium text-gray-700">{activeBrgyName}</span>.
        </p>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search by patient name..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="input-field pl-9"
          />
        </div>
        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}
            className="input-field pl-9 pr-8 appearance-none"
          >
            <option value="all">All Status</option>
            {Object.entries(REPORT_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        {isSuperAdmin && (
          <div className="relative sm:w-64">
            <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <select
              value={facilityFilter}
              onChange={(e) => { setFacilityFilter(e.target.value); setPage(0); }}
              className="input-field pl-9 pr-8 appearance-none"
              aria-label="Filter by facility"
            >
              <option value="all">All Facilities</option>
              {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm">{error}</div>
      )}
      {archiveNote && (
        <div className="p-3 rounded-lg bg-success-50 border border-success-200 text-success-700 text-sm flex items-center justify-between gap-3">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 flex-shrink-0" />{archiveNote}</span>
          <button onClick={() => setArchiveNote('')} className="text-success-500 hover:text-success-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
        </div>
      ) : reports.length === 0 ? (
        <div className="text-center py-12">
          <Inbox className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">No reports found</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Ref</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Patient</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Animal</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Date</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Severity</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Reporter</th>
                  {isSuperAdmin && <th className="text-right px-4 py-3 font-medium text-gray-600">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {reports.map((r) => (
                  <tr key={r.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">{reportReference(r.id)}</td>
                    <td className="px-4 py-3">
                      <Link to={`${detailPath}/${r.id}`} className="font-medium text-gray-900 hover:text-primary-600">
                        {r.patient_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {r.animal_type === 'other' && r.animal_type_other
                        ? `Others — ${r.animal_type_other}`
                        : ANIMAL_TYPE_LABELS[r.animal_type] ?? r.animal_type}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{formatDate(r.bite_date)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${SEVERITY_COLORS[r.severity]}`}>
                        {SEVERITY_LABELS[r.severity]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${REPORT_STATUS_COLORS[r.status]}`}>
                        {REPORT_STATUS_LABELS[r.status]}
                      </span>
                      {r.is_archived && (
                        <span className="block mt-0.5 text-xs text-gray-400">
                          Archived{r.archived_at ? ` ${formatDateTime(r.archived_at)}` : ''}
                          {r.archived_by && archiverNames[r.archived_by] ? ` by ${archiverNames[r.archived_by]}` : ''}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-500">
                      {(r as unknown as { reporter: { full_name: string } | null }).reporter?.full_name ?? 'Unknown'}
                      {isSuperAdmin && (r as unknown as { assigned_facility: { name: string } | null }).assigned_facility && (
                        <span className="block text-xs text-gray-400">
                          {(r as unknown as { assigned_facility: { name: string } | null }).assigned_facility?.name}
                        </span>
                      )}
                    </td>
                    {isSuperAdmin && view === 'active' && (
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setArchiveTarget(r)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                          title="Move this report to the Archived Reports view — nothing is deleted"
                        >
                          <Archive className="w-3.5 h-3.5" /> Archive
                        </button>
                      </td>
                    )}
                    {isSuperAdmin && view === 'archived' && (
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => restoreReport(r)}
                          disabled={restoringId === r.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-primary-600 bg-primary-50 hover:bg-primary-100 transition-colors disabled:opacity-50"
                          title="Return this report to the active reports list"
                        >
                          {restoringId === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArchiveRestore className="w-3.5 h-3.5" />}
                          {restoringId === r.id ? 'Restoring…' : 'Restore'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
              <p className="text-sm text-gray-500">
                Page {page + 1} of {totalPages}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage(Math.max(0, page - 1))}
                  disabled={page === 0}
                  className="btn-secondary py-1.5 px-3 flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" /> Prev
                </button>
                <button
                  onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
                  disabled={page >= totalPages - 1}
                  className="btn-secondary py-1.5 px-3 flex items-center gap-1"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Super Admin archive confirmation. The database function re-checks
          the caller's role, so this dialog only gates the request. */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => !archiving && setArchiveTarget(null)}>
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center flex-shrink-0">
                <Archive className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-semibold text-gray-900">Archive this report?</h3>
                <p className="text-sm text-gray-500 mt-1">
                  <span className="font-medium text-gray-700">{archiveTarget.patient_name}</span>'s report
                  ({reportReference(archiveTarget.id)}) moves to the Archived Reports view and out of the active lists
                  and analytics. Nothing is deleted — all report information, patient records, attachments, treatment
                  and vaccination history are preserved, and you can restore it anytime.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setArchiveTarget(null)} disabled={archiving} className="btn-secondary">Cancel</button>
              <button onClick={confirmArchive} disabled={archiving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary-600 text-white text-sm font-medium hover:bg-primary-700 transition-colors disabled:opacity-50">
                {archiving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
                {archiving ? 'Archiving…' : 'Archive report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
