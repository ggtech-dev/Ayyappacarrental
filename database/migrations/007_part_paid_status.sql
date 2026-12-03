-- 007 · "Part-paid" payment status.
-- A booking where some money was verified but less than the advance used to show "Unpaid",
-- so staff could chase money already received. It now shows "part_paid" (pending proofs still win,
-- so the admin sees "Payment under review" while there is something to check).

CREATE OR REPLACE VIEW v_booking_summary AS
SELECT b.id, b.booking_ref, b.customer_id, u.full_name AS customer_name, u.phone AS customer_phone,
       u.email AS customer_email, b.car_id, c.name AS car_name, c.registration_no,
       b.pickup_at, b.return_at, b.actual_return_at, b.rate_plan, b.price_snapshot,
       b.rental_amount, b.other_charges, b.advance_amount, b.deposit_amount, b.amount_paid,
       (b.rental_amount + b.other_charges - b.amount_paid) AS balance_due,
       b.status, fn_status_label(b.status) AS status_label, b.hold_expires_at,
       b.cancel_requested, b.cancel_reason, b.admin_message, b.customer_note, b.created_at, b.updated_at,
       CASE WHEN b.amount_paid >= b.rental_amount + b.other_charges THEN 'fully_paid'
            WHEN b.amount_paid >= b.advance_amount THEN 'advance_paid'
            WHEN EXISTS (SELECT 1 FROM payment_evidence pe WHERE pe.booking_id=b.id AND pe.status='pending') THEN 'under_review'
            WHEN b.amount_paid > 0 THEN 'part_paid'
            ELSE 'unpaid' END AS payment_status,
       d.received AS deposit_received, d.refunded AS deposit_refunded, d.deducted AS deposit_deducted,
       d.held AS deposit_held, d.deposit_status
  FROM bookings b
  JOIN users u ON u.id = b.customer_id
  JOIN cars  c ON c.id = b.car_id
  CROSS JOIN LATERAL fn_deposit_summary(b.id) d;
