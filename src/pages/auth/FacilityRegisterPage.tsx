import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Barangay } from '@/types';
import { getErrorMessage } from '@/lib/utils';
import {
  Loader2, AlertCircle, CheckCircle2, ChevronDown, Building2, MapPin, ArrowLeft,
} from 'lucide-react';

/**
 * Signed-in Facility Administrator registers their facility from the
 * dashboard. The account already exists and is verified; the facility starts
 * pending and unlocks operational features once the Super Admin approves it.
 */
export default function FacilityRegistrationPage() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();

  const [step, setStep] = useState<'form' | 'done'>('form');
  const [form, setForm] = useState({
    facilityName: '',
    facilityType: 'animal_bite_center',
    address: '',
    barangayId: '',
  });
  const [barangays, setBarangays] = useState<Barangay[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.from('barangays').select('*').order('name').then(({ data, error: err }) => {
      if (err) { setError(getErrorMessage(err, 'Failed to load barangays')); return; }
      if (data) setBarangays(data);
    });
  }, []);

  const set = (field: string) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (!form.facilityName.trim()) { setError('Facility name is required'); return; }

    setLoading(true);
    try {
      const { error: rpcError } = await supabase.rpc('register_facility_for_admin', {
        p_facility_name: form.facilityName.trim(),
        p_facility_type: form.facilityType,
        p_address: form.address.trim(),
        p_barangay_id: form.barangayId || null,
        p_latitude: null,
        p_longitude: null,
        p_phone: '',
      });
      if (rpcError) throw rpcError;

      await refreshProfile();
      setStep('done');
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Registration failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 relative"
      style={{ backgroundImage: 'url(/background.webp)', backgroundSize: 'cover', backgroundPosition: 'center' }}
    >
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative z-10 w-full max-w-lg">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-2 text-white/85 hover:text-white text-sm font-medium mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to dashboard
        </button>

        <div className="text-center mb-5">
          <Building2 className="w-12 h-12 mx-auto mb-2 text-white drop-shadow-md" />
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white drop-shadow-md tracking-tight">Register your facility</h1>
          <p className="font-display text-white/85 text-xs sm:text-sm font-semibold mt-1.5 drop-shadow">
            Link your Animal Bite Center to your administrator account
          </p>
        </div>

        <div className="bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-white/20 p-7">
          {step === 'form' && (
            <>
              <h2 className="text-xl font-bold text-gray-900 mb-1">Facility details</h2>
              <p className="text-gray-500 text-sm mb-5">
                You will become this facility's Facility Administrator. The
                City Health Office must approve the registration before
                operational features unlock.
              </p>

              {error && (
                <div className="mb-4 p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="facilityName" className="block text-sm font-medium text-gray-700 mb-1">Facility name <span className="text-primary-600">*</span></label>
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input id="facilityName" value={form.facilityName} onChange={set('facilityName')} className="input-field pl-9" placeholder="Dr. Care Animal Bite Center" required />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="facilityType" className="block text-sm font-medium text-gray-700 mb-1">Facility type</label>
                    <div className="relative">
                      <div className="input-field pl-9 flex items-center text-gray-700">Animal Bite Center (ABC)</div>
                      <Building2 className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    </div>
                    <p className="text-xs text-gray-400 mt-1">
                      BiteCare registers Animal Bite Centers only. Other facility types cannot be enrolled.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="barangayId" className="block text-sm font-medium text-gray-700 mb-1">Barangay</label>
                    <div className="relative">
                      <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <select id="barangayId" value={form.barangayId} onChange={set('barangayId')} className="input-field appearance-none pl-9 pr-10">
                        <option value="">Select barangay</option>
                        {barangays.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="address" className="block text-sm font-medium text-gray-700 mb-1">Facility address</label>
                  <input id="address" value={form.address} onChange={set('address')} className="input-field" placeholder="House no., street" />
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full flex items-center justify-center gap-2 py-2.5">
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {loading ? 'Submitting...' : 'Register facility'}
                </button>
              </form>
            </>
          )}

          {step === 'done' && (
            <div className="text-center py-4">
              <div className="w-12 h-12 rounded-full bg-success-50 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-6 h-6 text-success-600" />
              </div>
              <h2 className="text-lg font-bold text-gray-900 mb-2">Registration submitted</h2>
              <p className="text-sm text-gray-500 mb-6">
                <span className="font-semibold text-gray-700">{form.facilityName}</span> is
                now awaiting approval from the City Health Office. You can
                review your profile while you wait; case management, staff
                accounts and reports unlock once the Super Admin approves the
                registration.
              </p>
              <button type="button" onClick={() => navigate('/dashboard', { replace: true })} className="btn-primary w-full py-2.5">
                Back to dashboard
              </button>
            </div>
          )}
        </div>

        <p className="text-center text-sm text-white/70 drop-shadow mt-5">
          <Link to="/" className="hover:underline">BiteCare home</Link>
        </p>
      </div>
    </div>
  );
}
