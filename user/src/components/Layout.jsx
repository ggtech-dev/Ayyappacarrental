import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import { api } from '@shared/lib/api.js';
import { BackButton } from '@shared/components/BackButton.jsx';
import ChatWidget from './ChatWidget.jsx';
import { Icon } from './Icons.jsx';

// The admin panel is a separate app (admin/). Dev: http://localhost:5178/admin · Live: https://admin.<domain>/admin
export const ADMIN_URL = import.meta.env.VITE_ADMIN_URL || '/admin';

export const SettingsCtx = { value: null };

const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : null);

/** Where the header back arrow goes on each page (null = no arrow). */
function backTarget(pathname, search) {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return null;
  if (/^\/cars\/[^/]+$/.test(p)) return { to: `/cars${search}` };            // keeps the chosen dates
  if (/^\/account\/.+/.test(p)) return { to: '/account' };
  if (p === '/forgot-password') return { to: '/login' };
  if (p === '/login' || p === '/register') return { to: safeNext(new URLSearchParams(search).get('next')) || '/' };
  return { to: '/' };                                                       // cars, how it works, contact, account, terms…
}

export function usePublicSettings() {
  const [s, setS] = useState(SettingsCtx.value);
  useEffect(() => {
    if (SettingsCtx.value) return;
    api('/settings/public').then((d) => { SettingsCtx.value = d.settings; setS(d.settings); }).catch(() => {});
  }, []);
  return s || {};
}

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const s = usePublicSettings();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const back = backTarget(loc.pathname, loc.search);

  const name = s.business_name || 'Ayyappa Car Rental Services';
  return (
    <>
      <a href="#main" className="sr-only">Skip to content</a>
      <div className="utilbar">
        <div className="container">
          <span className="util-item"><Icon name="clock" size={14} /> {s.business_hours || 'Open 24 hours · 7 days a week'}</span>
          <span className="util-right">
            {s.contact_phone && <a className="util-item" href={`tel:${s.contact_phone}`}><Icon name="phone" size={14} /> {s.contact_phone}</a>}
            {s.contact_email && <a className="util-item hide-sm" href={`mailto:${s.contact_email}`}><Icon name="mail" size={14} /> {s.contact_email}</a>}
          </span>
        </div>
      </div>
      <header className="topbar site-header">
        <div className="container" style={{ position: 'relative' }}>
          {back && <BackButton key={loc.pathname} to={back.to} mobileOnly={back.mobileOnly} />}
          <Link to="/" className="brand">
            <img src="/icons/icon-192.png" alt="" />
            <span>Ayyappa Car Rental<small>Self-drive car rentals</small></span>
          </Link>
          <button className="menu-btn" aria-expanded={open} aria-controls="mainnav" aria-label="Menu" onClick={() => setOpen(!open)}><Icon name="menu" size={22} /></button>
          <nav id="mainnav" className={`nav ${open ? 'open' : ''}`} aria-label="Main">
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/cars">Our fleet</NavLink>
            <NavLink to="/offers">Offers</NavLink>
            <NavLink to="/how-it-works">How it works</NavLink>
            <NavLink to="/contact">Contact</NavLink>
            {user?.role === 'customer' && <NavLink to="/account">My account</NavLink>}
            <span className="nav-sep" />
            {user ? (
              <a href="#logout" onClick={async (e) => { e.preventDefault(); await logout(); nav('/'); }}>Sign out</a>
            ) : (
              <>
                <NavLink to="/login">Sign in</NavLink>
                <Link to="/cars" className="btn btn-primary btn-sm nav-cta">Book a car</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main"><Outlet /></main>
      <ChatWidget />
      <footer className="site-footer">
        <div className="container footer-grid">
          <div className="footer-brand">
            <div className="brand"><img src="/icons/icon-192.png" alt="" /><span>{name}</span></div>
            <p>Clean, well-maintained self-drive cars with transparent pricing. Verified customers, secure payments and no hidden fees.</p>
            <Link to="/install" className="btn btn-sm footer-app">Download the app</Link>
          </div>
          <div>
            <h4>Rent a car</h4>
            <Link to="/cars">Our fleet</Link>
            <Link to="/offers">Offers &amp; deals</Link>
            <Link to="/how-it-works">How booking works</Link>
            <Link to="/register">Create an account</Link>
          </div>
          <div>
            <h4>Company</h4>
            <Link to="/contact">Contact us</Link>
            <Link to="/terms">Terms &amp; Conditions</Link>
            <Link to="/privacy">Privacy policy</Link>
          </div>
          <div className="footer-contact">
            <h4>Get in touch</h4>
            {s.contact_phone && <a href={`tel:${s.contact_phone}`}><Icon name="phone" size={16} /> {s.contact_phone}</a>}
            {s.contact_email && <a href={`mailto:${s.contact_email}`}><Icon name="mail" size={16} /> {s.contact_email}</a>}
            {s.business_hours && <span><Icon name="clock" size={16} /> {s.business_hours}</span>}
            {s.contact_address && <span><Icon name="pin" size={16} /> {s.contact_address}</span>}
          </div>
        </div>
        <div className="container footer-bottom">
          <span>© {new Date().getFullYear()} {name}. All rights reserved.</span>
          <span>Prices in ₹ · Indian Standard Time</span>
        </div>
      </footer>
    </>
  );
}
