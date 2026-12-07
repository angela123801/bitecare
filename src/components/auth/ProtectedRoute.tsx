import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import type { UserRole } from '@/types';
import { useIsMobile } from '@/lib/useIsMobile';
import { Loader2, Building2 } from 'lucide-react';

interface ProtectedRouteProps {
  children: React.ReactNode;
  minRole?: UserRole;
  // A role (or roles) that must never reach this route, whatever its rank.
  // Used for the report form (the Super Admin oversees bite reports but does
  // not file them) and for the vaccination screen (workers and residents
  // only — Facility Administrators no longer manage vaccinations).
  denyRole?: UserRole | UserRole[];
}

export function ProtectedRoute({ children, minRole, denyRole }: ProtectedRouteProps) {
  const { user, profile, loading, profileLoading, isRoleAtLeast, facilityApprovalStatus } = useAuth();
  const location = useLocation();
  const isMobile = useIsMobile();

  if (loading || (user && !profile && profileLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
          <p className="text-sm text-gray-500">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    // Phones open on resident registration, so the role chooser is the correct
    // place to land after a refresh or a lost session.
    return <Navigate to={isMobile ? '/roles' : '/'} state={{ from: location }} replace />;
  }

  if (!profile.is_active) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-xl shadow-sm border max-w-md text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Account Deactivated</h2>
          <p className="text-gray-600 text-sm">
            Your account has been deactivated. Please contact an administrator for assistance.
          </p>
        </div>
      </div>
    );
  }

  if (profile.verification_status === 'pending_verification') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-xl shadow-sm border max-w-md text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Verification Pending</h2>
          <p className="text-gray-600 text-sm">
            This account has not been verified yet. An administrator must confirm the verification
            code before you can sign in.
          </p>
        </div>
      </div>
    );
  }

  // A Facility Administrator of a facility that has not been approved yet gets
  // a holding screen instead of operational features. The Super Admin must
  // approve the facility registration first.

  if (minRole && !isRoleAtLeast(minRole)) {
    return <Navigate to="/dashboard" replace />;
  }

  // The Super Admin monitors every facility, approved or not. A Facility
  // Administrator of an unapproved facility sees only this screen, and their
  // staff and residents are cut off as well because the database filters rows
  // by approved facilities.
  const isPendingFacilityAdmin =
    profile.role === 'admin' &&
    profile.facility_id != null &&
    facilityApprovalStatus != null &&
    facilityApprovalStatus !== 'approved';
  if (isPendingFacilityAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-xl shadow-sm border max-w-md text-center">
          <div className="w-12 h-12 rounded-full bg-warning-50 flex items-center justify-center mx-auto mb-4">
            <Building2 className="w-6 h-6 text-warning-600" />
          </div>
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Awaiting facility approval</h2>
          <p className="text-gray-600 text-sm">
            Your facility's registration has not been approved yet. You can review your profile and
            sign out, but case management, staff accounts and reports unlock once the Super Admin
            approves the facility.
          </p>
        </div>
      </div>
    );
  }

  const denied = denyRole !== undefined && (typeof denyRole === 'string'
    ? profile.role === denyRole
    : denyRole.includes(profile.role));
  if (denied) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

interface RoleGateProps {
  children: React.ReactNode;
  minRole: UserRole;
  fallback?: React.ReactNode;
}

export function RoleGate({ children, minRole, fallback = null }: RoleGateProps) {
  const { isRoleAtLeast } = useAuth();
  if (!isRoleAtLeast(minRole)) return <>{fallback}</>;
  return <>{children}</>;
}
