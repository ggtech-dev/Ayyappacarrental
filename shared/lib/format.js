export const TZ = 'Asia/Kolkata';

export const inr = (v, opts = {}) => {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: opts.decimals ?? (Number.isInteger(n) ? 0 : 2), maximumFractionDigits: 2 });
};

export const dateTime = (v) => v ? new Date(v).toLocaleString('en-IN', {
  timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
}) : '—';

export const dateOnly = (v) => v ? new Date(v).toLocaleDateString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** "YYYY-MM-DDTHH:mm" typed in a datetime-local box is Indian time → ISO with +05:30 */
export const localToIso = (v) => (v ? `${v}:00+05:30` : '');

/** Date → value for a datetime-local input, in Indian time */
export const isoToLocal = (d) => {
  const t = new Date(new Date(d).getTime() + 5.5 * 3600000);
  return t.toISOString().slice(0, 16);
};

export const plusHours = (h) => {
  const d = new Date(Date.now() + h * 3600000);
  d.setMinutes(0, 0, 0);
  return d;
};

export const PLAN_LABELS = { hourly: 'Hourly', half_day: '12-hour package', daily: 'Full day (24 h)', multi_day: 'Multi-day' };
export const DOC_LABELS = { aadhaar: 'Aadhaar card', driving_licence: 'Driving licence', pan: 'PAN card' };
export const VERIF_LABELS = { not_submitted: 'Documents not submitted', pending: 'Verification pending', approved: 'Verified', rejected: 'Action needed' };
export const PAYMENT_LABELS = { unpaid: 'Unpaid', part_paid: 'Part-paid (advance short)', under_review: 'Payment under review', advance_paid: 'Advance paid', fully_paid: 'Fully paid' };
export const DEPOSIT_LABELS = { not_due: 'Not due', due: 'Due', received: 'Received', partially_refunded: 'Partially refunded', refunded: 'Refunded', deducted: 'Deducted' };

export const statusTone = (s) => ({
  confirmed: 'ok', ready_for_pickup: 'ok', active: 'info', completed: 'ok', returned: 'info', approved: 'ok', verified: 'ok',
  fully_paid: 'ok', advance_paid: 'info', refunded: 'ok', received: 'info',
  payment_pending: 'warn', payment_under_review: 'warn', requested: 'warn', pending: 'warn', under_review: 'warn', due: 'warn',
  unpaid: 'warn', part_paid: 'warn', not_submitted: 'muted', not_due: 'muted',
  rejected: 'bad', cancelled: 'bad', expired: 'muted', deducted: 'bad', partially_refunded: 'info', blocked: 'bad',
}[s] || 'muted');
