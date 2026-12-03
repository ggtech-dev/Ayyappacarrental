import { Link, NavLink, Outlet } from 'react-router-dom';
import { api } from '@shared/lib/api.js';
import { inr, dateTime, PAYMENT_LABELS } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty } from '@shared/components/ui.jsx';

export function AdminLayout() {
  const [d] = useLoad(() => api('/admin/dashboard'), []);
  const s = d?.stats || {};
  const count = (n) => (n > 0 ? <span className="badge badge-warn">{n}</span> : null);
  return (
    <div className="admin-shell">
      <nav className="admin-side" aria-label="Admin">
        <NavLink to="/admin" end>Dashboard</NavLink>
        <NavLink to="/admin/bookings">Bookings {count(s.cancel_requests)}</NavLink>
        <NavLink to="/admin/payments">Payment review {count(s.pending_payments)}</NavLink>
        <NavLink to="/admin/customers">Customers &amp; IDs {count(s.pending_documents)}</NavLink>
        <NavLink to="/admin/inspections">Inspections &amp; gallery</NavLink>
        <NavLink to="/admin/cars">Cars &amp; prices</NavLink>
        <NavLink to="/admin/promotions">Offers &amp; promotions</NavLink>
        <NavLink to="/admin/tracking">Tracking</NavLink>
        <NavLink to="/admin/reports">Reports</NavLink>
        <NavLink to="/admin/terms">Terms &amp; Conditions</NavLink>
        <NavLink to="/admin/settings">Settings</NavLink>
        <NavLink to="/admin/audit">Audit log</NavLink>
      </nav>
      <div className="admin-main"><Outlet /></div>
    </div>
  );
}

export function AdminDashboard() {
  const [d, { loading, error }] = useLoad(() => api('/admin/dashboard'), []);
  if (loading) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  const s = d.stats;
  const cards = [
    ['Booking requests (all)', s.total_requests, '/admin/bookings'],
    ['Confirmed / ready', s.confirmed, '/admin/bookings?status=confirmed'],
    ['Active rentals', s.active_rentals, '/admin/bookings?status=active'],
    ['Available cars', `${s.available_cars} / ${s.total_cars}`, '/admin/tracking'],
    ['Pending ID reviews', s.pending_documents, '/admin/customers?verification=pending', s.pending_documents > 0],
    ['Pending payment reviews', s.pending_payments, '/admin/payments', s.pending_payments > 0],
    ['Revenue collected', inr(s.revenue_collected), '/admin/reports'],
    ['Outstanding balances', inr(s.outstanding_balance), '/admin/reports'],
    ['Deposits held', inr(s.deposits_held), '/admin/reports'],
    ['Deposits due for refund', inr(s.deposits_due_refund), '/admin/bookings?status=returned', Number(s.deposits_due_refund) > 0],
  ];
  return (
    <div className="stack">
      <h1>Dashboard</h1>
      <div className="grid grid-4">
        {cards.map(([l, v, to, hl]) => (
          <Link key={l} to={to} className={`card stat ${hl ? 'hl' : ''}`} style={{ textDecoration: 'none' }}>
            <div className="v">{v}</div><div className="l">{l}</div>
          </Link>
        ))}
      </div>
      {d.cancel_requests.length > 0 && (
        <div className="alert alert-warn">
          <strong>Cancellation requests:</strong>{' '}
          {d.cancel_requests.map((c) => <Link key={c.id} to={`/admin/bookings/${c.id}`} style={{ marginRight: 12 }}>{c.booking_ref} ({c.customer_name})</Link>)}
        </div>
      )}
      <div className="card stack">
        <div className="row between"><h2 style={{ margin: 0 }}>Latest bookings</h2><Link to="/admin/bookings">All bookings →</Link></div>
        {d.recent_bookings.length === 0 ? <Empty>No bookings yet.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Ref</th><th>Customer</th><th>Car</th><th>Pickup</th><th>Status</th><th>Payment</th><th className="right">Balance</th></tr></thead>
            <tbody>{d.recent_bookings.map((b) => (
              <tr key={b.id}>
                <td><Link to={`/admin/bookings/${b.id}`}>{b.booking_ref}</Link></td><td>{b.customer_name}</td><td>{b.car_name}</td>
                <td className="nowrap">{dateTime(b.pickup_at)}</td><td><Badge status={b.status}>{b.status_label}</Badge></td>
                <td><Badge status={b.payment_status}>{PAYMENT_LABELS[b.payment_status]}</Badge></td><td className="right">{inr(b.balance_due)}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
