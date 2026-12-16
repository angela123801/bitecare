import { useNavigate } from 'react-router-dom';
import { Shield, UserCog, Stethoscope, User, ArrowRight, IdCard, ChevronRight, Building2 } from 'lucide-react';
import { ROLE_LABELS } from '@/config/constants';
import { MOBILE_LOGIN_ROLES } from '@/lib/navigation';
import InstallAppButton from '@/components/auth/InstallAppButton';
import { useIsMobile } from '@/lib/useIsMobile';

interface RoleCard {
  role: string;
  icon: React.ReactNode;
  color: string;
  bgColor: string;
  borderColor: string;
  description: string;
}

const roles: RoleCard[] = [
  {
    role: 'super_admin',
    icon: <Shield className="w-8 h-8" />,
    color: 'text-primary-700',
    bgColor: 'bg-primary-50 group-hover:bg-primary-100',
    borderColor: 'border-primary-200 group-hover:border-primary-300',
    description: 'Full system control, analytics, and account management',
  },
  {
    role: 'admin',
    icon: <UserCog className="w-8 h-8" />,
    color: 'text-accent-800',
    bgColor: 'bg-accent-100 group-hover:bg-accent-200',
    borderColor: 'border-accent-200 group-hover:border-accent-300',
    description: 'Manage users, facilities, reports and education',
  },
  {
    role: 'health_worker',
    icon: <Stethoscope className="w-8 h-8" />,
    color: 'text-primary-600',
    bgColor: 'bg-primary-50 group-hover:bg-primary-100',
    borderColor: 'border-primary-200 group-hover:border-primary-300',
    description: 'Patient care, vaccinations and appointments',
  },
  {
    role: 'user',
    icon: <User className="w-8 h-8" />,
    color: 'text-accent-700',
    bgColor: 'bg-accent-100 group-hover:bg-accent-200',
    borderColor: 'border-accent-200 group-hover:border-accent-300',
    description: 'Report bites and track your treatment records',
  },
];

export default function RoleSelectionPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  // On phones only Health Worker and Resident are offered; on tablet and
  // desktop all four roles remain available.
  const visibleRoles = isMobile
    ? roles.filter((r) => MOBILE_LOGIN_ROLES.includes(r.role as (typeof MOBILE_LOGIN_ROLES)[number]))
    : roles;

  const handleRoleSelect = (role: string) => {
    navigate(`/login?role=${role}`, { replace: true });
  };

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-6 relative"
      style={{
        backgroundImage: 'url(/ABC_Animal_Care_Badge.png)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/40 to-black/60" />

      {/*
        The heading shadows are kept to the two cheapest variants. drop-shadow-lg
        and shadow-2xl are large multi-layer blurs that are re-composited on
        every paint and were a measurable part of the mobile layout cost; the
        smaller variants read the same over this background.
      */}
      <div className="relative z-10 w-full max-w-2xl">
        {/* Logo */}
        <div className="text-center mb-8">
          <img
            src="/logo.png"
            alt="BiteCare Logo"
            width={192}
            height={192}
            fetchPriority="high"
            decoding="async"
            className="w-24 h-24 mx-auto mb-4 drop-shadow-md"
          />
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white drop-shadow-md tracking-tight">
            BiteCare
          </h1>
          <p className="font-display text-white/90 text-sm sm:text-base font-semibold mt-2 drop-shadow leading-snug max-w-md mx-auto">
            Animal Bite Management &amp; Monitoring System
          </p>
          <p className="text-white/60 text-xs font-medium mt-1">Bacolod City, Negros Occidental</p>
        </div>

        {/* On phones, registration is the primary action and role choice is secondary. */}
        {isMobile ? (
          <>
            <div className="text-center mb-5">
              <h2 className="text-xl font-bold text-white drop-shadow-md">Welcome to BiteCare</h2>
              <p className="text-white/70 text-sm mt-1 drop-shadow">
                Create your account to report bites and track your treatment
              </p>
            </div>
            <button
              onClick={() => navigate('/register')}
              className="group w-full flex items-center gap-4 bg-white/95 rounded-2xl border-2 border-white/30 p-5 text-left transition-all duration-300 hover:scale-[1.02] hover:shadow-lg hover:-translate-y-1"
            >
              <div className="w-14 h-14 rounded-2xl bg-accent-100 group-hover:bg-accent-200 flex items-center justify-center flex-shrink-0 transition-colors">
                <User className="w-8 h-8 text-accent-700" />
              </div>
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-bold text-gray-900">Register as Resident</span>
                <span className="block text-sm text-gray-500 mt-0.5 leading-relaxed">
                  Sign up with your mobile number and verify by SMS
                </span>
                <span className="flex items-center gap-1.5 mt-2 text-xs font-semibold text-primary-600">
                  Create account
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                </span>
              </span>
            </button>

            <button
              onClick={() => navigate('/login')}
              className="group w-full flex items-center justify-between gap-3 mt-3 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 px-4 py-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2 text-sm font-medium text-white">
                <User className="w-4 h-4 flex-shrink-0" />
                Already have an account? Sign in
              </span>
              <ChevronRight className="w-4 h-4 text-white/70 flex-shrink-0 transition-transform group-hover:translate-x-1" />
            </button>

            <button
              onClick={() => navigate('/register-facility-admin')}
              className="group w-full flex items-center justify-between gap-3 mt-3 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 px-4 py-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2 text-sm font-medium text-white">
                <Building2 className="w-4 h-4 flex-shrink-0" />
                Register your health facility
              </span>
              <ChevronRight className="w-4 h-4 text-white/70 flex-shrink-0 transition-transform group-hover:translate-x-1" />
            </button>
          </>
        ) : (
          <>
            <div className="text-center mb-6">
              <h2 className="text-xl sm:text-2xl font-bold text-white drop-shadow-md">
                Select Your Role
              </h2>
              <p className="text-white/70 text-sm mt-1 drop-shadow">
                Choose your account type to continue
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {visibleRoles.map((r) => (
                <button
                  key={r.role}
                  onClick={() => handleRoleSelect(r.role)}
                  className="group relative bg-white/95 rounded-2xl border-2 p-5 text-left transition-all duration-300 hover:scale-[1.02] hover:shadow-lg hover:-translate-y-1"
                  style={{
                    borderColor: 'rgba(255,255,255,0.3)',
                  }}
                >
                  <div className={`w-14 h-14 rounded-2xl ${r.bgColor} flex items-center justify-center mb-3 transition-colors`}>
                    <span className={r.color}>{r.icon}</span>
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 group-hover:text-gray-700 transition-colors">
                    {ROLE_LABELS[r.role as keyof typeof ROLE_LABELS]}
                  </h3>
                  <p className="text-sm text-gray-500 mt-1 leading-relaxed">
                    {r.description}
                  </p>
                  <div className="flex items-center gap-1.5 mt-3 text-xs font-semibold text-primary-600">
                    <span>Sign in</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </button>
              ))}
            </div>

            <p className="text-center mt-6">
              <button
                onClick={() => navigate('/register-facility-admin')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 px-4 py-2.5 text-sm font-medium text-white transition-colors"
              >
                <Building2 className="w-4 h-4" />
                Register your health facility
              </button>
            </p>
          </>
        )}

        {/* Install App */}
        <div className="mt-6 flex justify-center">
          <InstallAppButton />
        </div>

        {/* Choose Different Role — revealed by the button below on phones. */}
        {isMobile && (
          <div className="mt-6 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/roles')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-sm font-medium border border-white/25 transition-colors"
            >
              <IdCard className="w-4 h-4" />
              Choose Different Role
            </button>
            <p className="text-white/60 text-xs text-center max-w-xs">
              Health workers and staff sign in with a staff ID
            </p>
            <button
              type="button"
              onClick={() => navigate('/register-facility-admin')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 px-4 py-2 text-white text-sm font-medium transition-colors"
            >
              <Building2 className="w-4 h-4" />
              Register your health facility
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
