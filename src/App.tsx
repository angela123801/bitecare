import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';

// Kept eager: the public landing page is what Lighthouse measures as the
// largest contentful paint on first visit, so splitting it would only add a
// round trip to the most important screen. It is also tiny, and it no longer
// drags the Supabase client along — see below.
import RoleSelectionPage from '@/pages/auth/RoleSelectionPage';

/*
 * AuthProvider is loaded on demand rather than at the top of the tree.
 *
 * It imports @supabase/supabase-js (about 120 kB) to restore a session. The
 * landing page and the role picker never sign anyone in or read a session, so
 * wrapping the whole router in the provider forced every visitor to download
 * the Supabase client before the first screen could paint. Only the auth
 * screens and the signed-in area are wrapped, so the client loads with the
 * first page that can actually use it.
 */
const AuthProvider = lazy(() =>
  import('@/contexts/AuthContext').then((m) => ({ default: m.AuthProvider })),
);

// Also deferred: it reads the signed-in profile through useAuth, so it can only
// load after the provider does. Importing it eagerly would pull the Supabase
// client straight back into the entry bundle.
const ProtectedRoute = lazy(() =>
  import('@/components/auth/ProtectedRoute').then((m) => ({ default: m.ProtectedRoute })),
);

const AppLayout = lazy(() => import('@/components/layout/AppLayout'));

const MobileRoleSelectionPage = lazy(() => import('@/pages/auth/MobileRoleSelectionPage'));
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/auth/RegisterPage'));
const FacilityRegisterPage = lazy(() => import('@/pages/auth/FacilityRegisterPage'));
const FacilityAdminRegisterPage = lazy(() => import('@/pages/auth/FacilityAdminRegisterPage'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/ResetPasswordPage'));
const DashboardPage = lazy(() => import('@/pages/shared/DashboardPage'));
const ProfilePage = lazy(() => import('@/pages/shared/ProfilePage'));
const NotificationsPage = lazy(() => import('@/pages/shared/NotificationsPage'));
const MapPage = lazy(() => import('@/pages/shared/MapPage'));
const EducationPage = lazy(() => import('@/pages/shared/EducationPage'));
const FirstAidPage = lazy(() => import('@/pages/shared/FirstAidPage'));
const MyReportsPage = lazy(() => import('@/pages/user/MyReportsPage'));
const NewReportPage = lazy(() => import('@/pages/user/NewReportPage'));
const ReportDetailPage = lazy(() => import('@/pages/user/ReportDetailPage'));
const MyVaccinationsPage = lazy(() => import('@/pages/user/MyVaccinationsPage'));
const AllReportsPage = lazy(() => import('@/pages/admin/AllReportsPage'));
const UserManagementPage = lazy(() => import('@/pages/admin/UserManagementPage'));
const CreateAccountPage = lazy(() => import('@/pages/admin/CreateAccountPage'));
const FacilityManagementPage = lazy(() => import('@/pages/admin/FacilityManagementPage'));
const PatientAssignmentsPage = lazy(() => import('@/pages/admin/PatientAssignmentsPage'));
const EducationManagementPage = lazy(() => import('@/pages/admin/EducationManagementPage'));
const VaccinationManagementPage = lazy(() => import('@/pages/shared/VaccinationManagementPage'));
const AppointmentsPage = lazy(() => import('@/pages/shared/AppointmentsPage'));
const AuditLogPage = lazy(() => import('@/pages/admin/AuditLogPage'));
const AnalyticsPage = lazy(() => import('@/pages/admin/AnalyticsPage'));

/**
 * Shown while a route's code is being fetched. It mirrors the app's existing
 * loading treatment (centred spinner on the page background) so a slow
 * connection sees a stable, familiar placeholder instead of a blank screen,
 * and it reserves the viewport height so nothing below it jumps when the real
 * page replaces it.
 */
function RouteFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <Loader2 className="w-8 h-8 animate-spin text-primary-500" aria-label="Loading" />
    </div>
  );
}

/** AuthProvider plus the suspense boundary its own code-split needs. */
function AuthArea() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public landing page — no auth state needed, so no Supabase client */}
          <Route path="/" element={<RoleSelectionPage />} />

          {/* Screens that sign a user in, or read the restored session */}
          <Route element={<AuthArea />}>
            <Route path="/roles" element={<MobileRoleSelectionPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/register-facility" element={<FacilityRegisterPage />} />
            <Route path="/register-facility-admin" element={<FacilityAdminRegisterPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Protected */}
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/education" element={<EducationPage />} />
              <Route path="/first-aid" element={<FirstAidPage />} />

              {/* Health Worker+ — residents no longer have My Reports */}
              <Route path="/my-reports" element={<ProtectedRoute minRole="health_worker"><MyReportsPage /></ProtectedRoute>} />
              <Route path="/reports/new" element={<ProtectedRoute denyRole="super_admin"><NewReportPage /></ProtectedRoute>} />
              <Route path="/reports/:id" element={<ReportDetailPage />} />
              <Route path="/my-vaccinations" element={<MyVaccinationsPage />} />

              {/* Health Worker only — Facility Administrators no longer
                  manage vaccination records; residents use /my-vaccinations */}
              <Route path="/vaccinations" element={<ProtectedRoute minRole="health_worker" denyRole={['super_admin', 'admin']}><VaccinationManagementPage /></ProtectedRoute>} />
              <Route path="/appointments" element={<ProtectedRoute minRole="health_worker" denyRole="super_admin"><AppointmentsPage /></ProtectedRoute>} />
              <Route path="/cases" element={<ProtectedRoute minRole="health_worker"><AllReportsPage detailPath="/cases" title="Case Management" /></ProtectedRoute>} />
              <Route path="/cases/:id" element={<ProtectedRoute minRole="health_worker"><ReportDetailPage /></ProtectedRoute>} />

              {/* Admin+ */}
              <Route path="/admin/reports" element={<ProtectedRoute minRole="admin"><AllReportsPage detailPath="/admin/reports" /></ProtectedRoute>} />
              <Route path="/admin/reports/:id" element={<ProtectedRoute minRole="admin"><ReportDetailPage /></ProtectedRoute>} />
              <Route path="/admin/users" element={<ProtectedRoute minRole="admin"><UserManagementPage /></ProtectedRoute>} />
              <Route path="/admin/patients" element={<ProtectedRoute minRole="admin"><PatientAssignmentsPage /></ProtectedRoute>} />
              <Route path="/admin/users/new" element={<ProtectedRoute minRole="admin" denyRole="super_admin"><CreateAccountPage /></ProtectedRoute>} />
              <Route path="/admin/facility-registration" element={<ProtectedRoute minRole="admin"><FacilityRegisterPage /></ProtectedRoute>} />
              <Route path="/admin/facilities" element={<ProtectedRoute minRole="admin"><FacilityManagementPage /></ProtectedRoute>} />
              <Route path="/admin/education" element={<ProtectedRoute minRole="admin" denyRole="admin"><EducationManagementPage /></ProtectedRoute>} />

              {/* Super Admin */}
              <Route path="/admin/activity-log" element={<ProtectedRoute minRole="super_admin"><AuditLogPage /></ProtectedRoute>} />
              <Route path="/admin/analytics" element={<ProtectedRoute minRole="super_admin"><AnalyticsPage /></ProtectedRoute>} />
            </Route>
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
