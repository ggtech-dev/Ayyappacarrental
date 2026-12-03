-- 006 · Partial advance payments.
-- When the admin verifies a payment that is smaller than the booking advance, the booking stays
-- "Payment Under Review" (it still holds the car — the customer has paid something), and the
-- customer is now told exactly how much is still needed and asked to upload the remaining proof.
-- Before this, nothing told the customer a balance of the advance was outstanding.

CREATE OR REPLACE FUNCTION fn_review_payment(p_evidence BIGINT, p_admin BIGINT, p_decision TEXT,
                                             p_amount NUMERIC, p_reason TEXT, p_ref TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE e payment_evidence%ROWTYPE; b bookings%ROWTYPE; v_kind TEXT; v_new_status TEXT;
BEGIN
  SELECT * INTO e FROM payment_evidence WHERE id = p_evidence FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment proof not found.' USING ERRCODE = 'CR404'; END IF;
  IF e.status <> 'pending' THEN RAISE EXCEPTION 'This proof was already %.', e.status USING ERRCODE = 'CR409'; END IF;
  SELECT * INTO b FROM bookings WHERE id = e.booking_id FOR UPDATE;

  IF p_decision = 'verified' THEN
    IF p_amount IS NULL OR p_amount <= 0 THEN
      RAISE EXCEPTION 'Enter the amount you actually received.' USING ERRCODE = 'CR400';
    END IF;
    IF b.amount_paid + p_amount > b.rental_amount + b.other_charges THEN
      RAISE EXCEPTION 'Amount exceeds the total due (₹%). Record deposits in the deposit ledger instead.',
        b.rental_amount + b.other_charges - b.amount_paid USING ERRCODE = 'CR400';
    END IF;
    v_kind := CASE WHEN b.amount_paid < b.advance_amount THEN 'advance' ELSE 'balance' END;
    UPDATE payment_evidence SET status='verified', verified_amount=p_amount, decision_reason=p_reason,
           upi_reference = COALESCE(NULLIF(trim(p_ref),''), upi_reference),
           verified_by=p_admin, verified_at=now() WHERE id = p_evidence;
    INSERT INTO payments (booking_id, kind, amount, method, reference, evidence_id, notes, recorded_by)
    VALUES (b.id, v_kind, p_amount, 'upi', COALESCE(NULLIF(trim(p_ref),''), e.upi_reference), p_evidence, p_reason, p_admin);
    UPDATE bookings SET amount_paid = amount_paid + p_amount WHERE id = b.id RETURNING * INTO b;
    PERFORM fn_notify(b.customer_id, format('We received ₹%s for booking %s.', p_amount, b.booking_ref),
                      '/account/bookings/' || b.id);
    IF b.status = 'payment_under_review' AND b.amount_paid >= b.advance_amount THEN
      PERFORM fn_change_booking_status(b.id, 'confirmed', p_admin, 'Advance verified');
    ELSIF b.status = 'payment_under_review' AND b.amount_paid < b.advance_amount
          AND NOT EXISTS (SELECT 1 FROM payment_evidence WHERE booking_id = b.id AND status = 'pending') THEN
      PERFORM fn_notify(b.customer_id,
        format('Booking %s: we received ₹%s so far. Please pay the remaining ₹%s of the advance and upload the payment proof.',
               b.booking_ref, b.amount_paid, b.advance_amount - b.amount_paid),
        '/account/bookings/' || b.id);
      UPDATE bookings SET admin_message = format('Advance part-paid: ₹%s received, ₹%s still to pay.', b.amount_paid, b.advance_amount - b.amount_paid)
       WHERE id = b.id;
    END IF;
  ELSIF p_decision = 'rejected' THEN
    IF COALESCE(trim(p_reason),'') = '' THEN
      RAISE EXCEPTION 'Please give the customer a reason.' USING ERRCODE = 'CR400';
    END IF;
    UPDATE payment_evidence SET status='rejected', decision_reason=p_reason, verified_by=p_admin, verified_at=now()
     WHERE id = p_evidence;
    IF b.status = 'payment_under_review'
       AND NOT EXISTS (SELECT 1 FROM payment_evidence WHERE booking_id=b.id AND status='pending') THEN
      PERFORM fn_change_booking_status(b.id, 'payment_pending', p_admin, 'Payment proof rejected: ' || p_reason);
    ELSE
      PERFORM fn_notify(b.customer_id, format('Payment proof for %s was rejected: %s', b.booking_ref, p_reason),
                        '/account/bookings/' || b.id);
    END IF;
  ELSE
    RAISE EXCEPTION 'Decision must be verified or rejected.' USING ERRCODE = 'CR400';
  END IF;

  PERFORM fn_audit(p_admin, 'payment_' || p_decision, 'payment_evidence', p_evidence,
                   jsonb_build_object('amount', p_amount, 'reason', p_reason, 'booking', b.id));
  SELECT status INTO v_new_status FROM bookings WHERE id = b.id;
  RETURN jsonb_build_object('evidence_id', p_evidence, 'decision', p_decision, 'booking_status', v_new_status);
END $$;
