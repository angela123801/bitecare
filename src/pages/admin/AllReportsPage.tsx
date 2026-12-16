import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { REPORT_STATUS_LABELS, REPORT_STATUS_COLORS, SEVERITY_LABELS, SEVERITY_COLORS, ANIMAL_TYPE_LABELS } from '@/config/constants';
import { formatDate, getErrorMessage, reportReference } from '@/lib/utils';
import type { BiteReport, HealthcareFacility } from '@/types';
import { Search, Loader2, Filter, ChevronLeft, ChevronRight, Inbox, Eye, Building2, MapPin, Trash2, X, CheckCircle2 } from 'lucide-react';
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
      if (statusFilter !== 'all' && statusFilter !== 'archived') q = q.eq('status', statusFilter);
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
  const [deleteTarget, setDeleteTarget] = useState<BiteReport | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteNote, setDeleteNote] = useState('');
  const [deleting, setDeleting] = useState(false);

  async function submitDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError('');
    const { data, error: rpcErr } = await supabase.rpc('super_admin_delete_report', {
      p_report_id: deleteTarget.id,
      p_reason: deleteReason.trim(),
    });
    if (rpcErr) {
      setError(getErrorMessage(rpcErr, 'The report could not be deleted.'));
    } else {
      const summary = data as { patient_name?: string } | null;
      const paths = (summary?.photo_storage_paths as string[] | null) ?? [];
      setDeleteNote(
        `Report for ${summary?.patient_name ?? deleteTarget.patient_name} permanently deleted.` +
        (paths.length > 0 ? ` ${paths.length} photo file(s) remain in the bite-photos storage bucket and can be removed in the Supabase Dashboard.` : ''),
      );
      setDeleteTarget(null);
      setDeleteReason('');
      fetchReports();
    }
    setDeleting(false);
  }

  useEffect(() => {
    fetchReports();
  }, [page, statusFilter, facilityFilter, search, barangayFilter]);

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

    if (statusFilter === 'archived') query = query.eq('is_archived', true);
    else if (statusFilter !== 'all') {
      query = query.eq('status', statusFilter).eq('is_archived', false);
    } else {
      // "All" lists the active records; archived ones live in their own filter.
      query = query.eq('is_archived', false);
    }
    if (search) query = query.ilike('patient_name', `%${search}%`);
    if (facilityFilter !== 'all') query = query.eq('assigned_facility_id', facilityFilter);
    if (barangayFilter !== 'all') {
      if (barangayFilter === 'none') query = query.or('incident_barangay_id.is.null,patient_barangay_id.is.null');
      else query = query.or(`incident_barangay_id.eq.${barangayFilter},patient_barangay_id.eq.${barangayFilter}`);
    }

    const { data, count, error: err } = await query;
    if (err) { setError(getErrorMessage(err, 'Unable to load reports.')); setReports([]); setTotal(0); }
    else { setReports((data as unknown as BiteReport[]) ?? []); setTotal(count ?? 0); }
    setLoading(false);
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const barangayGroups = useBarangayGroups(isSuperAdmin, facilityFilter, statusFilter, search);
  const activeBrgyName =
    barangayFilter === 'all' ? '' : barangayFilter === 'none' ? 'Unspecified location' : barangayGroups.find((g) => g.barangayId === barangayFilter)?.name ?? '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          <p className="text-sm text-gray-500 mt-1">{total} total reports</p>
        </div>
      </div>

      {isSuperAdmin && (
        <div className="p-3 rounded-xl bg-primary-50 border border-primary-200 text-primary-800 flex items-start gap-3">
          <Eye className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">View-only mode</p>
            <p className="text-sm mt-0.5">
              You can open, search and review every bite report. Case updates, assignment, status changes and
              archiving are performed by Admins and Health Workers.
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
            <option value="archived">Archived</option>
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
      {deleteNote && (
        <div className="p-3 rounded-lg bg-success-50 border border-success-200 text-success-700 text-sm flex items-center justify-between gap-3">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 flex-shrink-0" />{deleteNote}</span>
          <button onClick={() => setDeleteNote('')} className="text-success-500 hover:text-success-700"><X className="w-4 h-4" /></button>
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
                        <span className="ml-1 inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-gray-200 text-gray-700">
                          Archived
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
                    {isSuperAdmin && (
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => { setDeleteTarget(r); setDeleteReason(''); }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-danger-600 bg-danger-50 hover:bg-danger-100 transition-colors"
                          title="Permanently delete this report and its linked records"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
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

      {/* Super Admin permanent-delete confirmation. The database function
          re-checks the caller's role, so this dialog only gates the request. */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => !deleting && setDeleteTarget(null)}>
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-danger-50 text-danger-600 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-semibold text-gray-900">Permanently delete this report?</h3>
                <p className="text-sm text-gray-500 mt-1">
                  This removes <span className="font-medium text-gray-700">{deleteTarget.patient_name}</span>'s report
                  ({reportReference(deleteTarget.id)}) and everything linked to it — vaccination records,
                  assignments, status history, photos and related notifications. This cannot be undone.
                </p>
              </div>
            </div>
            <label className="block text-sm font-medium text-gray-700 mt-4 mb-1" htmlFor="delete-reason">Reason (recorded in the audit log)</label>
            <textarea
              id="delete-reason"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              rows={2}
              placeholder="e.g. beta test data"
              className="input-field resize-none"
            />
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setDeleteTarget(null)} disabled={deleting} className="btn-secondary">Cancel</button>
              <button onClick={submitDelete} disabled={deleting} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-danger-600 text-white text-sm font-medium hover:bg-danger-700 transition-colors disabled:opacity-50">
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {deleting ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
