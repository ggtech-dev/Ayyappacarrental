import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import { Spinner } from '@shared/components/ui.jsx';
import { BackButton } from '@shared/components/BackButton.jsx';
import { AdminLogin, SITE_URL } from './pages/AdminLogin.jsx';
import { AdminLayout, AdminDashboard } from './pages/AdminShell.jsx';
import { AdminInspections, AdminInspectionDetail } from './pages/AdminInspections.jsx';
import { AdminTerms } from './pages/AdminTerms.jsx';
import { AdminCars, AdminCarEdit } from './pages/AdminCars.jsx';
import { AdminCustomers, AdminCustomerDetail } from './pages/AdminCustomers.jsx';
import { AdminBookings, AdminBookingDetail, AdminPayments } from './pages/AdminBookings.jsx';
import { AdminTracking, AdminReports, AdminSettings, AdminAudit } from './pages/AdminOps.jsx';
import { AdminPromotions, AdminPromotionEdit } from './pages/AdminPromotions.jsx';

/** Detail pages get a back arrow to their list; the sections themselves are in the side menu. */
function backTarget(pathname) {
  const m = pathname.match(/^\/admin\/(bookings|customers|cars|inspections|promotions)\/[^/]+\/?$/);
  return m ? `/admin/${m[1]}` : null;
}

function TopBar() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const back = backTarget(loc.pathname);
  return (
    <header className="topbar">
      <div className="container" style={{ position: 'relative', maxWidth: 'none' }}>
        {back && <BackButton key={loc.pathname} to={back} />}
        <a href="/admin" className="brand">
          <img src="/icons/icon-192.png" alt="" />
          <span>Ayyappa Car Rental<small>Admin panel</small></span>
        </a>
        <nav className="admin-topnav" aria-label="Account">
          <a href={SITE_URL} target="_blank" rel="noreferrer">View website ↗</a>
          {user && (
            <a href="#logout" onClick={async (e) => { e.preventDefault(); await logout(); nav('/admin/login', { replace: true }); }}>
              Sign out ({user.full_name?.split(' ')[0] || 'admin'})
            </a>
          )}
        </nav>
      </div>
    </header>
  );
}

/** UI guard for convenience only — the API enforces the admin role on every /api/admin request. */
function AdminOnly() {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Spinner />;
  if (!user || user.role !== 'admin') {
    return <Navigate to={`/admin/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  }
  return <AdminLayout />;
}

function Frame() {
  return <><TopBar /><main id="main"><Outlet /></main></>;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Frame />}>
        <Route path="admin/login" element={<AdminLogin />} />
        <Route path="admin" element={<AdminOnly />}>
          <Route index element={<AdminDashboard />} />
          <Route path="bookings" element={<AdminBookings />} />
          <Route path="bookings/:id" element={<AdminBookingDetail />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="customers" element={<AdminCustomers />} />
          <Route path="customers/:id" element={<AdminCustomerDetail />} />
          <Route path="cars" element={<AdminCars />} />
          <Route path="cars/:id" element={<AdminCarEdit />} />
          <Route path="inspections" element={<AdminInspections />} />
          <Route path="inspections/:bookingId" element={<AdminInspectionDetail />} />
          <Route path="promotions" element={<AdminPromotions />} />
          <Route path="promotions/:id" element={<AdminPromotionEdit />} />
          <Route path="terms" element={<AdminTerms />} />
          <Route path="tracking" element={<AdminTracking />} />
          <Route path="reports" element={<AdminReports />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="audit" element={<AdminAudit />} />
        </Route>
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}
