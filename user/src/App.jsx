import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import Layout, { ADMIN_URL } from './components/Layout.jsx';
import { Spinner } from '@shared/components/ui.jsx';
import { InstallPage } from './components/InstallApp.jsx';
import { Home, HowItWorks, Contact, Privacy, NotFound } from './pages/Public.jsx';
import { Cars, CarDetail } from './pages/Cars.jsx';
import { Login, Register, ForgotPassword } from './pages/Auth.jsx';
import { TermsPage } from './pages/Terms.jsx';
import { OffersPage } from './pages/Offers.jsx';
import { Account, Documents, BookingDetail } from './pages/account/Account.jsx';

/** Admin accounts belong in the separate admin app. */
function GoToAdmin() {
  window.location.replace(ADMIN_URL);
  return <Spinner />;
}

/** UI guard for convenience only — the API enforces roles on every request. */
function CustomerOnly({ children }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (user.role !== 'customer') return <GoToAdmin />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="cars" element={<Cars />} />
        <Route path="cars/:id" element={<CarDetail />} />
        <Route path="offers" element={<OffersPage />} />
        <Route path="how-it-works" element={<HowItWorks />} />
        <Route path="contact" element={<Contact />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="install" element={<InstallPage />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<Navigate to="/forgot-password" replace />} />
        <Route path="terms" element={<TermsPage />} />

        <Route path="account" element={<CustomerOnly><Account /></CustomerOnly>} />
        <Route path="account/documents" element={<CustomerOnly><Documents /></CustomerOnly>} />
        <Route path="account/bookings/:id" element={<CustomerOnly><BookingDetail /></CustomerOnly>} />

        <Route path="admin/*" element={<GoToAdmin />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
