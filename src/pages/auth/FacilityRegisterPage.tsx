import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import type { Barangay } from '@/types';
import { FACILITY_TYPE_LABELS } from '@/config/constants';
import { getErrorMessage, normalizePhMobile, isValidPhMobile } from '@/lib/utils';
import { useIsMobile } from '@/lib/useIsMobile';
import {
  Eye, EyeOff, Loader2, AlertCircle, CheckCircle2, ChevronDown, Building2, MapPin, Phone, Mail, Lock,
} from 'lucide-react';
import OtpPanel from '@/components/auth/OtpPanel';
import {
  sendOtp,
  verifyOtp,
  allowedChannelsForRole,
  otpDeliveryMessage,
  OtpError,
  type OtpChannel,
  type OtpChannelOption,
} from '@/lib/otp';

type Step = 'form' | 'otp' | 'done';

/**
 * Public facility registration. The person registering creates their own
 * account (verified by SMS, like resident signup) and their facility, which
 * starts out pending. The Super Admin must approve the facility before its
 * administrator can use operational features.
 */
export default function FacilityRegisterPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const roleChooserTarget = isMobile ? '/roles' : '/';

  const [step, setStep] = useState<Step>('form');
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    facilityName: '',
    facilityType: 'animal_bite_center',
    address: '',
    barangayId: '',
  });
  const [barangays, setBarangays] = useState<Barangay[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);

  // OTP state
  const [channels, setChannels] = useState<OtpChannelOption[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<OtpChannel>('sms');
  const [destinationMasked, setDestinationMasked] = useState('');
  const [expiresIn, setExpiresIn] = useState(300);
  const [resendIn, setResendIn] = useState(60);
  const [resetSignal, setResetSignal] = useState(0);
  const [otpInfo, setOtpInfo] = useState('');

  useEffect(() => {
    supabase.from('barangays').select('*').order('name').then(({ data, error: err }) => {
      if (err) { setError(getErrorMessage(err, 'Failed to load barangays')); return; }
      if (data) setBarangays(data);
    });
  }, []);

  const set = (field: string) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const sendCode = async (channel: OtpChannel) => {
    const result = await sendOtp({ purpose: 'verification', channel });
    setDestinationMasked(result.destination_masked);
    setExpiresIn(result.expires_in);
    setResendIn(result.resend_in);
    setResetSignal((n) => n + 1);
    setOtpInfo(otpDeliveryMessage(channel, result.delivered, result.provider_configured));
  };

  // --- Create the account, register the facility, then send the code ---
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (!form.fullName.trim()) { setError('Your full name is required'); return; }
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Enter a valid email address, or leave the field blank.');
      return;
    }
    if (form.password.length < 6) { setError('Password must be at least 6 characters'); return; }
    if (form.password !== form.confirmPassword) { setError('Passwords do not match'); return; }
    if (!form.facilityName.trim()) { setError('Facility name is required'); return; }

    const normalizedPhone = normalizePhMobile(form.phone);
    if (!isValidPhMobile(normalizedPhone)) {
      setError('A valid Philippine mobile number is required (for example 09171234567). Your verification code is sent by SMS.');
      return;
    }

    setForm((f) => ({ ...f, phone: normalizedPhone }));
    setLoading(true);
    try {
      const authEmail = email || `${normalizedPhone.replace(/\D/g, '')}@phone.bitecare.local`;
      const { error: signUpError } = await supabase.auth.signUp({
        email: authEmail,
        password: form.password,
        options: { data: { full_name: form.fullName.trim() } },
      });
      if (signUpError) throw signUpError;

      // Turns the fresh account into the facility's Facility Administrator and
      // files the facility as pending Super Admin approval.
      const { error: rpcError } = await supabase.rpc('public_complete_facility_registration', {
        p_facility_name: form.facilityName.trim(),
        p_facility_type: form.facilityType,
        p_address: form.address.trim(),
        p_barangay_id: form.barangayId || null,
        p_latitude: null,
        p_longitude: null,
        p_phone: normalizedPhone,
        p_full_name: form.fullName.trim(),
      });
      if (rpcError) throw rpcError;

      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error('Account was created but no session was established.');

      const permitted = allowedChannelsForRole();
      const options: OtpChannelOption[] = permitted.map((channel) => ({
        channel,
        destination_masked: normalizedPhone.slice(0, 4) + '****' + normalizedPhone.slice(-2),
      }));
      setChannels(options);
      const chosen = permitted[0];
      setSelectedChannel(chosen);
      await sendCode(chosen);
      setStep('otp');
    } catch (err: unknown) {
      const msg = getErrorMessage(err, 'Registration failed');
      setError(msg.includes('already registered') ? 'An account with this email already exists' : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectChannel = async (channel: OtpChannel) => {
    if (channel === selectedChannel || resending) return;
    setError(''); setOtpInfo('');
    setResending(true);
    try {
      setSelectedChannel(channel);
      await sendCode(channel);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send the code');
    } finally {
      setResending(false);
    }
  };

  const handleResend = async () => {
    if (resendIn > 0 || resending) return;
    setError(''); setOtpInfo('');
    setResending(true);
    try {
      await sendCode(selectedChannel);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not resend the code');
    } finally {
      setResending(false);
    }
  };

  const handleVerifyOtp = async (code: string) => {
    if (verifying) return;
    setError(''); setOtpInfo('');
    setVerifying(true);
    try {
      await verifyOtp({ purpose: 'verification', otp: code });
      setStep('done');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Verification failed';
      setError(
        err instanceof OtpError && typeof err.attemptsLeft === 'number'
          ? `${message} (${err.attemptsLeft} attempt${err.attemptsLeft === 1 ? '' : 's'} left)`
          : message,
      );
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 relative"
      style={{ backgroundImage: 'url(/background.webp)', backgroundSize: 'cover', backgroundPosition: 'center' }}
    >
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative z-10 w-full max-w-lg">
        <div className="text-center mb-5">
          <Building2 className="w-12 h-12 mx-auto mb-2 text-white drop-shadow-md" />
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white drop-shadow-md tracking-tight">Register your facility</h1>
          <p className="font-display text-white/85 text-xs sm:text-sm font-semibold mt-1.5 drop-shadow">
            Create a Facility Administrator account for your health facility
          </p>
        </div>

        <div className="bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-white/20 p-7">
          {step === 'form' && (
            <>
              <h2 className="text-xl font-bold text-gray-900 mb-1">Facility details</h2>
              <p className="text-gray-500 text-sm mb-5">
                You will become this facility's Facility Administrator after the City Health Office approves it.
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
                    <input id="facilityName" value={form.facilityName} onChange={set('facilityName')} className="input-field pl-9" placeholder="City Health Office" required />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="facilityType" className="block text-sm font-medium text-gray-700 mb-1">Facility type</label>
                    <div className="relative">
                      <select id="facilityType" value={form.facilityType} onChange={set('facilityType')} className="input-field appearance-none pl-9 pr-10">
                        {Object.entries(FACILITY_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    </div>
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

                <div className="border-t border-gray-100 pt-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Administrator account</p>

                  <div className="space-y-4">
                    <div>
                      <label htmlFor="fullName" className="block text-sm font-medium text-gray-700 mb-1">Your full name <span className="text-primary-600">*</span></label>
                      <input id="fullName" value={form.fullName} onChange={set('fullName')} className="input-field" placeholder="Juan Dela Cruz" required />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="phone" className="block text-sm font-medium text-gray-700 mb-1">
                          Mobile number <span className="text-primary-600">*</span>
                        </label>
                        <div className="relative">
                          <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                          <input id="phone" type="tel" value={form.phone} onChange={set('phone')} className="input-field pl-9" placeholder="09XX XXX XXXX" required />
                        </div>
                        <p className="text-xs text-gray-400 mt-1">
                          This becomes your login ID, and your verification code is sent here.
                        </p>
                      </div>
                      <div>
                        <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                          Email <span className="text-gray-400 font-normal">(optional)</span>
                        </label>
                        <div className="relative">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                          <input id="email" type="email" value={form.email} onChange={set('email')} className="input-field pl-9" placeholder="you@example.com" autoComplete="email" />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">Password</label>
                        <div className="relative">
                          <input id="password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={set('password')} className="input-field pr-10" placeholder="Min. 6 characters" required autoComplete="new-password" minLength={6} />
                          <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 mb-1">Confirm password</label>
                        <div className="relative">
                          <input id="confirmPassword" type={showPassword ? 'text' : 'password'} value={form.confirmPassword} onChange={set('confirmPassword')} className="input-field pr-10" placeholder="Repeat password" required autoComplete="new-password" />
                          <Lock className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full flex items-center justify-center gap-2 py-2.5">
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {loading ? 'Submitting...' : 'Create account and register facility'}
                </button>
              </form>
            </>
          )}

          {step === 'otp' && (
            <OtpPanel
              channels={channels}
              selectedChannel={selectedChannel}
              onSelectChannel={handleSelectChannel}
              destinationMasked={destinationMasked}
              expiresIn={expiresIn}
              resendIn={resendIn}
              resetSignal={resetSignal}
              verifying={verifying}
              resending={resending}
              error={error}
              info={otpInfo}
              onVerify={handleVerifyOtp}
              onResend={handleResend}
              onBack={() => { setStep('form'); setError(''); setOtpInfo(''); }}
              title="Verify your account"
            />
          )}

          {step === 'done' && (
            <div className="text-center py-4">
              <div className="w-12 h-12 rounded-full bg-success-50 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-6 h-6 text-success-600" />
              </div>
              <h2 className="text-lg font-bold text-gray-900 mb-2">Registration submitted</h2>
              <p className="text-sm text-gray-500 mb-6">
                Your account is verified, and <span className="font-semibold text-gray-700">{form.facilityName}</span> is
                now awaiting approval from the City Health Office. You can sign in, but the facility's
                features stay limited until the Super Admin approves the registration.
              </p>
              <button type="button" onClick={() => navigate('/login', { replace: true })} className="btn-primary w-full py-2.5">
                Go to sign in
              </button>
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-sm text-white/80 drop-shadow">
          Already have an account?{' '}
          <Link to="/login" className="text-white font-semibold hover:underline">Sign in</Link>
        </p>
        <p className="text-center text-sm text-white/70 drop-shadow mt-1">
          <Link to={roleChooserTarget} className="hover:underline">Choose a different role</Link>
        </p>
      </div>
    </div>
  );
}
