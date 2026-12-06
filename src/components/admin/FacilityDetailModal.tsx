import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { FACILITY_TYPE_LABELS, REPORT_STATUS_LABELS, REPORT_STATUS_COLORS } from '@/config/constants';
import { formatDate, getErrorMessage, cn } from '@/lib/utils';
import type { HealthcareFacility, Profile, BiteReport } from '@/types';
import {
  X, Loader2, MapPin, Clock, Building2, ShieldCheck,
  ShieldAlert, Info, Stethoscope, ClipboardList, User,
} from 'lucide-react';

interface Props {
  facility: HealthcareFacility;
  onClose: () => void;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-gray-100 last:border-0">
      <span className="text-sm text-gray-500 flex-shrink-0">{label}</span>
      <span className="text-sm font-medium text-gray-900 text-right">{value || '—'}</span>
    </div>
  );
}

/**
 * Read-only drill-down for one approved ABC Center: facility details,
 * approval status, designated administrator, health workers and the
 * patients currently assigned to the center. Strictly view-only — nothing
 * here mutates data, and every query runs under row-level security.
 */
export default function FacilityDetailModal({ facility, onClose }: Props) {
  const [admin, setAdmin] = useState<Profile | null>(null);
  const [workers, setWorkers] = useState<Profile[]>([]);
  const [patients, setPatients] = useState<BiteReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      const [adminRes, workersRes, patientsRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('facility_id', facility.id).eq('role', 'admin').maybeSingle(),
        supabase.from('profiles').select('*').eq('facility_id', facility.id).eq('role', 'health_worker').order('full_name'),
        supabase.from('bite_reports').select('*').eq('assigned_facility_id', facility.id).order('created_at', { ascending: false }).limit(50),
      ]);
      if (cancelled) return;
      if (adminRes.error || workersRes.error || patientsRes.error) {
        setError(
          getErrorMessage(adminRes.error ?? workersRes.error ?? patientsRes.error, 'Unable to load the center details.'),
        );
        setAdmin(null);
        setWorkers([]);
        setPatients([]);
      } else {
        setAdmin((adminRes.data as Profile | null) ?? null);
        setWorkers((workersRes.data as Profile[]) ?? []);
        setPatients((patientsRes.data as BiteReport[]) ?? []);
      }
      setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [facility.id]);

  const workerName = (id: string | null) =>
    id ? workers.find((w) => w.id === id)?.full_name ?? admin?.full_name ?? '—' : 'Unassigned';

  const approvalBadge =
    facility.approval_status === 'approved' ? (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-success-50 text-success-700 border border-success-200">
        <ShieldCheck className="w-3.5 h-3.5" /> Approved
      </span>
    ) : facility.approval_status === 'pending' ? (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-warning-50 text-warning-800 border border-warning-200">
        <ShieldAlert className="w-3.5 h-3.5" /> Awaiting approval
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-danger-50 text-danger-700 border border-danger-200">
        <ShieldAlert className="w-3.5 h-3.5" /> Rejected
      </span>
    );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-6 border-b sticky top-0 bg-white rounded-t-2xl z-10">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-gray-900 leading-snug">{facility.name}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="text-xs font-medium text-primary-600 bg-primary-50 px-2 py-0.5 rounded-full">
                {FACILITY_TYPE_LABELS[facility.type] ?? facility.type}
              </span>
              {approvalBadge}
              {!facility.is_active && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border border-gray-200">
                  Inactive
                </span>
              )}
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600 flex-shrink-0" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
          </div>
        ) : error ? (
          <div className="m-6 p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm">{error}</div>
        ) : (
          <div className="p-6 space-y-6">
            <section>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
                <Building2 className="w-4 h-4" /> Facility information
              </h3>
              <div className="rounded-xl border border-gray-200 px-4 py-1">
                <Row label="Address" value={facility.address} />
                <Row label="Barangay" value={facility.barangay?.name} />
                <Row
                  label="Location"
                  value={
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-gray-400" />
                      {facility.latitude.toFixed(5)}, {facility.longitude.toFixed(5)}
                    </span>
                  }
                />
                <Row label="Phone" value={facility.phone} />
                <Row label="Email" value={facility.email} />
                <Row
                  label="Operating hours"
                  value={
                    facility.operating_hours ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-gray-400" /> {facility.operating_hours}
                      </span>
                    ) : '—'
                  }
                />
                <Row label="Services" value={facility.services?.join(', ')} />
                <Row label="Registered" value={formatDate(facility.created_at)} />
              </div>
            </section>

            <section>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
                <ShieldCheck className="w-4 h-4" /> Approval status
              </h3>
              <div className="rounded-xl border border-gray-200 px-4 py-1">
                <Row label="Status" value={approvalBadge} />
                <Row label="Verification" value={facility.verification_status ?? 'unverified'} />
              </div>
            </section>

            <section>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
                <User className="w-4 h-4" /> Designated administrator
              </h3>
              {admin ? (
                <div className="rounded-xl border border-gray-200 p-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary-50 text-primary-600 flex items-center justify-center flex-shrink-0 font-semibold">
                    {admin.full_name?.charAt(0) || '?'}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{admin.full_name}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Staff ID {admin.staff_id ?? '—'}
                      {admin.phone && ` · ${admin.phone}`}
                      {admin.email && ` · ${admin.email}`}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-500 rounded-xl border border-dashed border-gray-200 p-4">
                  No administrator account is linked to this center yet.
                </p>
              )}
            </section>

            <section>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
                <Stethoscope className="w-4 h-4" /> Health workers ({workers.length})
              </h3>
              {workers.length === 0 ? (
                <p className="text-sm text-gray-500 rounded-xl border border-dashed border-gray-200 p-4">
                  No health worker accounts under this center yet.
                </p>
              ) : (
                <div className="rounded-xl border border-gray-200 divide-y divide-gray-100">
                  {workers.map((w) => (
                    <div key={w.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{w.full_name}</p>
                        <p className="text-xs text-gray-500">Staff ID {w.staff_id ?? '—'}</p>
                      </div>
                      <span
                        className={cn(
                          'text-[11px] font-medium px-2 py-0.5 rounded-full flex-shrink-0',
                          w.is_active
                            ? 'bg-success-50 text-success-700'
                            : 'bg-gray-100 text-gray-500',
                        )}
                      >
                        {w.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
                <ClipboardList className="w-4 h-4" /> Assigned patients ({patients.length}
                {patients.length === 50 ? '+' : ''})
              </h3>
              {patients.length === 0 ? (
                <p className="text-sm text-gray-500 rounded-xl border border-dashed border-gray-200 p-4">
                  No patients have been assigned to this center yet.
                </p>
              ) : (
                <div className="rounded-xl border border-gray-200 divide-y divide-gray-100">
                  {patients.map((p) => (
                    <div key={p.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{p.patient_name}</p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          Handled by {workerName(p.assigned_worker_id)} · Bitten {formatDate(p.bite_date)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0',
                          REPORT_STATUS_COLORS[p.status],
                        )}
                      >
                        {REPORT_STATUS_LABELS[p.status]}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <p className="flex items-start gap-2 text-xs text-gray-400">
              <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
              This overview is read-only. Facility management is done by the center's administrator.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
