import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, normalizePhMobile, isValidPhMobile } from '@/lib/utils';
import { composeFullName, type NameParts } from '@/lib/nameParts';
import NameFields from '@/components/shared/NameFields';
import {
  Eye, EyeOff, Loader2, AlertCircle, CheckCircle2, Building2, Phone, Mail, Lock, ShieldCheck,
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

const COPY_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

/**
 * Public Facility Administrator account registration. Creates the
 * administrator's ACCOUNT only — no facility is registered or approved here.
 * After signing in, the administrator registers their facility from the
 * dashboard, and the Super Admin approves it before operational features
 * unlock.
 */
export default function FacilityAdminRegisterPage() {
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('form');
  const [form, setForm] = useState({
    name: { firstName: '', middleName: '', lastName: '', suffixName: '' } as NameParts,
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);

  const [channels, setChannels] = useState<OtpChannelOption[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<OtpChannel>('sms');
  const [destinationMasked, setDestinationMasked] = useState('');
  const [expiresIn, setExpiresIn] = useState(300);
  const [resendIn, setResendIn] = useState(60);
  const [resetSignal, setResetSignal] = useState(0);
  const [otpInfo, setOtpInfo] = useState('');
  const [staffId, setStaffId] = useState('');
  const [copied, setCopied] = useState(false);

  const set = (field: string) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const sendCode = async (channel: OtpChannel) => {
    const result = await sendOtp({ purpose: 'verification', channel });
    setDestinationMasked(result.destination_masked);
    setExpiresIn(result.expires_in);
    setResendIn(result.resend_in);
    setResetSignal((n) => n + 1);
    setOtpInfo(otpDeliveryMessage(channel, result.delivered, result.provider_configured));
  };

  // --- Create the account, claim the administrator role, then send the code ---
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (!form.name.firstName.trim() || !form.name.lastName.trim()) { setError('First name and last name are required'); return; }
    const email = form.email.trim();
    if (!email) { setError('An email address is required'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Enter a valid email address.');
      return;
    }
    if (form.password.length < 8) { setError('Password must be at least 8 characters'); return; }
    if (form.password !== form.confirmPassword) { setError('Passwords do not match'); return; }

    const normalizedPhone = normalizePhMobile(form.phone);
    if (!isValidPhMobile(normalizedPhone)) {
      setError('A valid Philippine mobile number is required (for example 09171234567). Your verification code is sent by SMS.');
      return;
    }

    setLoading(true);
    try {
      const composedName = composeFullName(form.name);
      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password: form.password,
        options: { data: { full_name: composedName } },
      });
      if (signUpError) throw signUpError;

      // Turns the fresh account into a Facility Administrator account. No
      // facility is created here — that happens after first sign-in.
      const { data: claimData, error: rpcError } = await supabase.rpc('claim_facility_admin_role', {
        p_full_name: composedName,
        p_phone: normalizedPhone,
      });
      if (rpcError) throw rpcError;
      const claimed = claimData as { staff_id?: string | null } | null;
      if (claimed?.staff_id) setStaffId(claimed.staff_id);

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
      if (!staffId) {
        // Fall back to reading the profile directly (the session is the
        // account owner, so this returns only their own row).
        const { data: userData } = await supabase.auth.getUser();
        if (userData.user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('staff_id')
            .eq('id', userData.user.id)
            .maybeSingle();
          if (profile?.staff_id) setStaffId(profile.staff_id);
        }
      }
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
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white drop-shadow-md tracking-tight">Facility Administrator registration</h1>
          <p className="font-display text-white/85 text-xs sm:text-sm font-semibold mt-1.5 drop-shadow">
            Create your administrator account for BiteCare
          </p>
        </div>

        <div className="bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-white/20 p-7">
          {step === 'form' && (
            <>
              <h2 className="text-xl font-bold text-gray-900 mb-1">Administrator account</h2>
              <p className="text-gray-500 text-sm mb-5">
                After verifying this account you will sign in and register your
                facility, which the City Health Office approves before your
                center goes live.
              </p>

              {error && (
                <div className="mb-4 p-3 rounded-lg bg-danger-50 border border-danger-200 text-danger-700 text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <NameFields value={form.name} onChange={(name) => setForm((f) => ({ ...f, name }))} autoComplete />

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
                      Your verification code is sent here. A unique Staff ID is generated for your account and shown after verification.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                      Email <span className="text-primary-600">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <input id="email" type="email" value={form.email} onChange={set('email')} className="input-field pl-9" placeholder="you@example.com" autoComplete="email" required />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">Password</label>
                    <div className="relative">
                      <input id="password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={set('password')} className="input-field pr-10" placeholder="Min. 8 characters" required autoComplete="new-password" minLength={8} />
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

                <div className="flex items-start gap-3 p-3 rounded-lg border border-primary-200 bg-primary-50">
                  <ShieldCheck className="w-4 h-4 text-primary-600 mt-0.5 flex-shrink-0" />
                  <span className="text-xs text-primary-800">
                    This form creates a Facility Administrator account only. It
                    cannot create Super Admin or Health Worker accounts, and no
                    facility is registered until you sign in.
                  </span>
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full flex items-center justify-center gap-2 py-2.5">
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {loading ? 'Creating account...' : 'Create administrator account'}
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
              <h2 className="text-lg font-bold text-gray-900 mb-2">Account created</h2>
              <p className="text-sm text-gray-500 mb-5">
                Your Facility Administrator account is verified.
              </p>

              {staffId ? (
                <div className="mb-5 p-4 rounded-xl border-2 border-amber-300 bg-amber-50 text-left">
                  <p className="text-xs font-semibold text-amber-800 uppercase tracking-wide mb-2">
                    Save your Staff Login ID — you need it to sign in
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-lg font-bold text-gray-900 tracking-wide bg-white border border-amber-200 rounded-lg px-3 py-2">
                      {staffId}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(staffId);
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 2000);
                      }}
                      className="btn-secondary px-3 py-2 flex items-center gap-1.5 text-sm"
                    >
                      {COPY_ICON}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="text-xs text-amber-700 mt-2">
                    Write it down or screenshot this screen. You will enter this
                    ID (or your email) with your password every time you sign in.
                  </p>
                </div>
              ) : (
                <div className="mb-5 p-4 rounded-xl border border-primary-200 bg-primary-50 text-left text-sm text-primary-800">
                  Your Staff Login ID was generated for this account. You can
                  view it anytime on your profile page after signing in.
                </div>
              )}

              <p className="text-sm text-gray-500 mb-6">
                Sign in with your Staff ID or email address to register your
                facility and start the approval process.
              </p>
              <button type="button" onClick={() => navigate('/login?role=admin', { replace: true })} className="btn-primary w-full py-2.5">
                Go to Facility Administrator sign in
              </button>
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-sm text-white/80 drop-shadow">
          Already have an account?{' '}
          <Link to="/login?role=admin" className="text-white font-semibold hover:underline">Sign in</Link>
        </p>
        <p className="text-center text-sm text-white/70 drop-shadow mt-1">
          <Link to="/roles" className="hover:underline">Choose a different role</Link>
        </p>
      </div>
    </div>
  );
}
