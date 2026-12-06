import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import {
  REPORT_STATUS_LABELS, REPORT_STATUS_COLORS, SEVERITY_LABELS, SEVERITY_COLORS,
} from '@/config/constants';
import { formatDate, formatDateTime, getErrorMessage, reportReference, cn } from '@/lib/utils';
import type { BiteReport, Profile } from '@/types';
import {
  Search, Loader2, ChevronLeft, ChevronRight, Inbox, UserPlus, Repeat2,
  X, History, UserCheck, AlertCircle, CheckCircle2, RefreshCw,
} from 'lucide-react';

const PAGE_SIZE = 15;

interface WorkerRow {
  id: string;
  full_name: string;
  is_active: boolean;
  load: number;
}

interface HistoryRow {
  id: string;
  report_id: string;
  previous_worker_id: string | null;
  new_worker_id: string;
  note: string;
  created_at: string;
}

type AssignKind = 'assign' | 'reassign';

export default function PatientAssignmentsPage() {
  const { profile } = useAuth();
  const facilityId = profile?.facility_id ?? null;

  const [reports, setReports] = useState<BiteReport[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [assignmentTab, setAssignmentTab] = useState<'all' | 'unassigned' | 'assigned'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [workers, setWorkers] = useState<WorkerRow[]>([]);
  const [workersLoading, setWorkersLoading] = useState(true);

  const [assignTarget, setAssignTarget] = useState<BiteReport | null>(null);
  const [assignKind, setAssignKind] = useState<AssignKind>('assign');
  const [selectedWorker, setSelectedWorker] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyNames, setHistoryNames] = useState<Record<string, string>>({});

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setPage(0); }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError('');
    let query = supabase
      .from('bite_reports')
      .select('*, assigned_worker:profiles!assigned_worker_id(id, full_name)', { count: 'exact' })
      .eq('is_archived', false)
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

    if (assignmentTab === 'unassigned') query = query.is('assigned_worker_id', null);
    if (assignmentTab === 'assigned') query = query.not('assigned_worker_id', 'is', null);
    if (search) query = query.ilike('patient_name', `%${search}%`);

    const { data, count, error: err } = await query;
    if (err) { setError(getErrorMessage(err, 'Unable to load patients.')); setReports([]); setTotal(0); }
    else { setReports((data as unknown as BiteReport[]) ?? []); setTotal(count ?? 0); }
    setLoading(false);
  }, [page, assignmentTab, search]);

  useEffect(() => { fetchReports(); }, [fetchReports]);

  // Active health workers of this facility plus their current patient load.
  // The list is derived from the same facility-scoped case rows RLS exposes,
  // so a worker or case outside this facility can never appear.
  const fetchWorkers = useCallback(async () => {
    if (!facilityId) return;
    setWorkersLoading(true);
    const [{ data: staff, error: staffErr }, { data: loads, error: loadErr }] = await Promise.all([
      supabase.from('profiles').select('id, full_name, is_active')
        .eq('role', 'health_worker').eq('facility_id', facilityId).order('full_name'),
      supabase.from('bite_reports').select('assigned_worker_id')
        .eq('assigned_facility_id', facilityId).not('assigned_worker_id', 'is', null),
    ]);
    if (staffErr || loadErr) {
      setError(getErrorMessage((staffErr ?? loadErr)!, 'Unable to load health workers.'));
      setWorkers([]);
    } else {
      const counts = new Map<string, number>();
      for (const row of (loads ?? []) as { assigned_worker_id: string }[]) {
        counts.set(row.assigned_worker_id, (counts.get(row.assigned_worker_id) ?? 0) + 1);
      }
      setWorkers(((staff ?? []) as Profile[]).map((s) => ({
        id: s.id, full_name: s.full_name, is_active: s.is_active, load: counts.get(s.id) ?? 0,
      })));
    }
    setWorkersLoading(false);
  }, [facilityId]);

  useEffect(() => { fetchWorkers(); }, [fetchWorkers]);

  const activeWorkers = useMemo(() => workers.filter((w) => w.is_active), [workers]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const openAssign = (report: BiteReport, kind: AssignKind) => {
    setAssignTarget(report);
    setAssignKind(kind);
    setSelectedWorker('');
    setAssignNote('');
    setError('');
  };

  const closeAssign = () => { setAssignTarget(null); setSelectedWorker(''); setAssignNote(''); };

  const submitAssign = async () => {
    if (!assignTarget || !selectedWorker) return;
    setSubmitting(true);
    setError('');
    const { error: rpcErr } = await supabase.rpc('assign_report_worker', {
      p_report_id: assignTarget.id,
      p_worker_id: selectedWorker,
      p_note: assignNote.trim(),
    });
    if (rpcErr) {
      setError(getErrorMessage(rpcErr, 'The assignment could not be saved.'));
    } else {
      setNotice(
        assignKind === 'assign'
          ? `${assignTarget.patient_name} has been assigned.`
          : `${assignTarget.patient_name} has been reassigned.`,
      );
      closeAssign();
      await Promise.all([fetchReports(), fetchWorkers()]);
    }
    setSubmitting(false);
  };

  const openHistory = async () => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    setError('');
    const { data, error: err } = await supabase
      .from('assignment_history')
      .select('id, report_id, previous_worker_id, new_worker_id, note, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (err) {
      setError(getErrorMessage(err, 'Unable to load the assignment history.'));
      setHistory([]);
    } else {
      const rows = (data ?? []) as HistoryRow[];
      setHistory(rows);
      const ids = Array.from(new Set(rows.flatMap((r) => [r.previous_worker_id, r.new_worker_id]).filter((x): x is string => !!x)));
      if (ids.length > 0) {
        const { data: people } = await supabase.from('profiles').select('id, full_name').in('id', ids);
        const map: Record<string, string> = {};
        for (const p of (people ?? []) as Profile[]) map[p.id] = p.full_name;
        setHistoryNames(map);
      } else {
        setHistoryNames({});
      }
    }
    setHistoryLoading(false);
  };

  const workerName = (id: string | null) => (id ? historyNames[id] ?? 'Unknown' : '—');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Patient Management</h1>
          <p className="text-sm text-gray-500 mt-1">
            Assign and reassign Health Workers to patient cases at your center. New intake cases become part of your center when first assigned.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => { fetchReports(); fetchWorkers(); }} className="btn-secondary inline-flex items-center gap-2">
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          <button onClick={openHistory} className="btn-secondary inline-flex items-center gap-2">
            <History className="w-4 h-4" /> Assignment history
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm flex items-center justify-between gap-3">
          <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}</span>
          <button onClick={() => setError('')} className="text-danger-500 hover:text-danger-700"><X className="w-4 h-4" /></button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-success-50 border border-success-200 text-success-700 text-sm flex items-center justify-between gap-3">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 flex-shrink-0" />{notice}</span>
          <button onClick={() => setNotice('')} className="text-success-500 hover:text-success-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Health worker roster with live patient load */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-primary-600" /> Health Workers at your center
        </h2>
        {workersLoading ? (
          <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-primary-600" /></div>
        ) : workers.length === 0 ? (
          <p className="text-sm text-gray-500">
            No health workers yet. Create one under Create Account; they will appear here ready to receive patients.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {workers.map((w) => (
              <span
                key={w.id}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm',
                  w.is_active ? 'border-gray-200 bg-gray-50 text-gray-800' : 'border-gray-200 bg-gray-100 text-gray-400 line-through',
                )}
                title={w.is_active ? undefined : 'Inactive — cannot receive patients'}
              >
                {w.full_name}
                <span className="text-xs font-medium text-gray-500">{w.load} patient{w.load === 1 ? '' : 's'}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Filters */}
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
        <div className="flex gap-2">
          {([
            ['all', 'All patients'],
            ['unassigned', 'Unassigned'],
            ['assigned', 'Assigned'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => { setAssignmentTab(key); setPage(0); }}
              className={cn(
                'px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                assignmentTab === key ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-primary-600" /></div>
      ) : reports.length === 0 ? (
        <div className="text-center py-12">
          <Inbox className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">No patients found</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Ref</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Patient</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Report date</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Health Worker</th>
                  <th className="text-right px-4 py-3 font-medium text-gray-600">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {reports.map((r) => {
                  const assigned = r.assigned_worker_id != null;
                  return (
                    <tr key={r.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-gray-500">{reportReference(r.id)}</td>
                      <td className="px-4 py-3">
                        <Link to={`/admin/reports/${r.id}`} className="font-medium text-gray-900 hover:text-primary-600">
                          {r.patient_name}
                        </Link>
                        <span className={cn('inline-flex px-2 py-0.5 rounded-full text-xs font-medium ml-2', SEVERITY_COLORS[r.severity])}>
                          {SEVERITY_LABELS[r.severity]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(r.bite_date)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className={cn('inline-flex px-2 py-0.5 rounded-full text-xs font-medium', REPORT_STATUS_COLORS[r.status])}>
                            {REPORT_STATUS_LABELS[r.status]}
                          </span>
                          {r.assigned_facility_id == null && (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200">
                              New intake
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {assigned ? (
                          <span className="text-gray-800">
                            {(r as unknown as { assigned_worker: { full_name: string } | null }).assigned_worker?.full_name ?? 'Unknown'}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-warning-50 text-warning-700 border border-warning-200">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openAssign(r, assigned ? 'reassign' : 'assign')}
                          className={cn('inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                            assigned ? 'btn-secondary' : 'btn-primary')}
                        >
                          {assigned ? <><Repeat2 className="w-3.5 h-3.5" /> Reassign</> : <><UserPlus className="w-3.5 h-3.5" /> Assign</>}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
              <p className="text-sm text-gray-500">Page {page + 1} of {totalPages}</p>
              <div className="flex gap-2">
                <button onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0} className="btn-secondary py-1.5 px-3 flex items-center gap-1">
                  <ChevronLeft className="w-4 h-4" /> Prev
                </button>
                <button onClick={() => setPage(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1} className="btn-secondary py-1.5 px-3 flex items-center gap-1">
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Assign / Reassign modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900 flex items-center gap-2">
                {assignKind === 'assign' ? <UserPlus className="w-5 h-5 text-primary-600" /> : <Repeat2 className="w-5 h-5 text-primary-600" />}
                {assignKind === 'assign' ? 'Assign Health Worker' : 'Reassign Health Worker'}
              </h2>
              <button onClick={closeAssign} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div className="rounded-lg bg-gray-50 border border-gray-100 p-3 text-sm">
                <p className="font-medium text-gray-900">{assignTarget.patient_name}</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Ref {reportReference(assignTarget.id)} &middot; Reported {formatDate(assignTarget.bite_date)}
                </p>
                {assignKind === 'reassign' && (
                  <p className="text-xs text-gray-600 mt-1">
                    Currently with{' '}
                    <span className="font-medium">
                      {(assignTarget as unknown as { assigned_worker: { full_name: string } | null }).assigned_worker?.full_name ?? 'Unknown'}
                    </span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Health Worker *</label>
                {workersLoading ? (
                  <div className="flex justify-center py-3"><Loader2 className="w-4 h-4 animate-spin text-primary-600" /></div>
                ) : activeWorkers.length === 0 ? (
                  <p className="text-sm text-warning-700 bg-warning-50 border border-warning-200 rounded-lg p-3">
                    No active health workers at your center yet. Create one first under Create Account.
                  </p>
                ) : (
                  <select
                    value={selectedWorker}
                    onChange={(e) => setSelectedWorker(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Select a health worker</option>
                    {activeWorkers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.full_name} ({w.load} patient{w.load === 1 ? '' : 's'})
                      </option>
                    ))}
                  </select>
                )}
                <p className="text-xs text-gray-400 mt-1">
                  Only active Health Workers of your center are listed.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Note (optional)</label>
                <textarea
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  rows={2}
                  className="input-field"
                  placeholder={assignKind === 'reassign' ? 'Reason for reassignment' : 'Anything the health worker should know'}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button onClick={closeAssign} className="btn-secondary">Cancel</button>
                <button
                  onClick={submitAssign}
                  disabled={!selectedWorker || submitting || activeWorkers.length === 0}
                  className="btn-primary inline-flex items-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {assignKind === 'assign' ? 'Assign' : 'Reassign'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assignment history modal */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900 flex items-center gap-2">
                <History className="w-5 h-5 text-primary-600" /> Assignment history
              </h2>
              <button onClick={() => setHistoryOpen(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 overflow-y-auto">
              {historyLoading ? (
                <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-primary-600" /></div>
              ) : history.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">No assignments have been made yet.</p>
              ) : (
                <ol className="space-y-3">
                  {history.map((h) => (
                    <li key={h.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3 text-sm">
                      <p className="text-gray-900">
                        {h.previous_worker_id
                          ? <><span className="font-medium">{workerName(h.previous_worker_id)}</span> → <span className="font-medium">{workerName(h.new_worker_id)}</span></>
                          : <><span className="font-medium">{workerName(h.new_worker_id)}</span> <span className="text-gray-500">(first assignment)</span></>}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Ref {reportReference(h.report_id)} &middot; {formatDateTime(h.created_at)}
                      </p>
                      {h.note && <p className="text-xs text-gray-600 mt-1">Note: {h.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
