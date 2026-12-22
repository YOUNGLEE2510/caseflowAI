import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth";
import { AppShell } from "./components/AppShell";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LoadingState } from "./components/ui";
import { useLocale } from "./i18n";
import { ConfirmationProvider } from "./components/ConfirmationProvider";
import { lazyPage } from "./utils/lazyPage";
import { clearReturnTo, rememberReturnTo } from "./utils/returnTo";

const LoginPage = lazyPage(async () => (await import("./pages/LoginPage")).LoginPage);
const ResetPasswordPage = lazyPage(async () => (await import("./pages/ResetPasswordPage")).ResetPasswordPage);
const UnitsPage = lazyPage(async () => (await import("./pages/UnitsPage")).UnitsPage);
const QrReportPage = lazyPage(async () => (await import("./pages/QrReportPage")).QrReportPage);
const OverviewPage = lazyPage(async () => (await import("./pages/OverviewPage")).OverviewPage);
const CasesPage = lazyPage(async () => (await import("./pages/CasesPage")).CasesPage);
const NewCasePage = lazyPage(async () => (await import("./pages/NewCasePage")).NewCasePage);
const CaseDetailPage = lazyPage(async () => (await import("./pages/CaseDetailPage")).CaseDetailPage);
const IncidentsPage = lazyPage(async () => (await import("./pages/IncidentsPage")).IncidentsPage);
const KnowledgePage = lazyPage(async () => (await import("./pages/KnowledgePage")).KnowledgePage);
const ServicesPage = lazyPage(async () => (await import("./pages/ServicesPage")).ServicesPage);
const RentalPage = lazyPage(async () => (await import("./pages/RentalPage")).RentalPage);
const UsersPage = lazyPage(async () => (await import("./pages/UsersPage")).UsersPage);
const PersonnelPage = lazyPage(async () => (await import("./pages/PersonnelPage")).PersonnelPage);
const SystemPage = lazyPage(async () => (await import("./pages/SystemPage")).SystemPage);
const ProfilePage = lazyPage(async () => (await import("./pages/ProfilePage")).ProfilePage);
const NotFoundPage = lazyPage(async () => (await import("./pages/NotFoundPage")).NotFoundPage);

function ProtectedRoutes() {
  const location = useLocation();
  const { user, loading } = useAuth();
  const { text } = useLocale();
  const signedIn = useRef(false);
  useEffect(() => {
    if (user) { signedIn.current = true; clearReturnTo(); }
  }, [user]);
  if (loading) {
    return (
      <div className="boot-screen">
        <LoadingState label={text("Đang mở không gian làm việc", "Opening your workspace")} />
      </div>
    );
  }
  if (user?.securityRequired && location.pathname !== "/profile") return <Navigate to="/profile" replace />;
  if (user) return <Outlet />;
  if (!signedIn.current) rememberReturnTo(location.pathname);
  return <Navigate to="/login" replace />;
}

function SystemRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const allowed = user && user.role === "manager";
  return allowed ? children : <Navigate to="/overview" replace />;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user && ["manager", "org_admin", "platform_admin"].includes(user.role) ? (
    children
  ) : (
    <Navigate to="/overview" replace />
  );
}

function IncidentRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user && user.role !== "requester" ? children : <Navigate to="/overview" replace />;
}

export default function App() {
  const { text } = useLocale();
  return (
    <ErrorBoundary><ConfirmationProvider><Suspense
      fallback={
        <div className="boot-screen">
          <LoadingState label={text("Đang tải không gian làm việc", "Loading workspace")} />
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/r/:token" element={<QrReportPage />} />
        <Route element={<ProtectedRoutes />}>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/rental" element={<IncidentRoute><RentalPage /></IncidentRoute>} />
            <Route path="/units" element={<IncidentRoute><UnitsPage /></IncidentRoute>} />
            <Route path="/personnel" element={<IncidentRoute><PersonnelPage /></IncidentRoute>} />
            <Route path="/cases" element={<CasesPage />} />
            <Route path="/cases/new" element={<NewCasePage />} />
            <Route path="/cases/:id" element={<CaseDetailPage />} />
            <Route
              path="/incidents"
              element={
                <IncidentRoute>
                  <IncidentsPage />
                </IncidentRoute>
              }
            />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="/system" element={<SystemRoute><SystemPage /></SystemRoute>} />
            <Route
              path="/services"
              element={
                <AdminRoute>
                  <ServicesPage />
                </AdminRoute>
              }
            />
            <Route
              path="/users"
              element={
                <AdminRoute>
                  <UsersPage />
                </AdminRoute>
              }
            />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense></ConfirmationProvider></ErrorBoundary>
  );
}
