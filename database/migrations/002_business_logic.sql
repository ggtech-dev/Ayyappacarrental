-- =====================================================================
-- Ayyappa Car Rental Services — business logic (functions & procedures)
-- Custom SQLSTATEs used by the API to map errors:
--   CR400 validation | CR403 not allowed | CR404 not found | CR409 conflict
-- =====================================================================
SET search_path TO car_rental_database;

-- ---------- settings helpers ----------
CREATE OR REPLACE FUNCTION fn_setting(p_key TEXT) RETURNS JSONB
LANGUAGE sql STABLE AS $$ SELECT value FROM app_settings WHERE key = p_key $$;

CREATE OR REPLACE FUNCTION fn_setting_num(p_key TEXT, p_default NUMERIC DEFAULT 0) RETURNS NUMERIC
LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT (value #>> '{}')::NUMERIC FROM app_settings WHERE key = p_key
                    AND jsonb_typeof(value) IN ('number','string') AND (value #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$'),
                  p_default)
$$;

-- ---------- audit & notification ----------
CREATE OR REPLACE FUNCTION fn_audit(p_actor BIGINT, p_action TEXT, p_entity TEXT, p_entity_id BIGINT,
                                    p_details JSONB DEFAULT NULL, p_ip TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE sql AS $$
  INSERT INTO audit_logs (actor_id, action, entity, entity_id, details, ip_address)
  VALUES (p_actor, p_action, p_entity, p_entity_id, p_details, p_ip)
$$;

CREATE OR REPLACE FUNCTION fn_notify(p_user BIGINT, p_message TEXT, p_link TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE sql AS $$ INSERT INTO notifications (user_id, message, link) VALUES (p_user, p_message, p_link) $$;

-- ---------- status labels ----------
CREATE OR REPLACE FUNCTION fn_status_label(p_status TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_status
    WHEN 'requested' THEN 'Requested'               WHEN 'payment_pending' THEN 'Payment Pending'
    WHEN 'payment_under_review' THEN 'Payment Under Review' WHEN 'confirmed' THEN 'Confirmed'
    WHEN 'ready_for_pickup' THEN 'Ready for Pickup'  WHEN 'active' THEN 'Active'
    WHEN 'returned' THEN 'Returned'                  WHEN 'completed' THEN 'Completed'
    WHEN 'rejected' THEN 'Rejected'                  WHEN 'cancelled' THEN 'Cancelled'
    WHEN 'expired' THEN 'Expired' ELSE p_status END
$$;

-- =====================================================================
-- PRICING : quote calculation (single source of truth for prices)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_calc_quote(p_car_id BIGINT, p_pickup TIMESTAMPTZ, p_return TIMESTAMPTZ, p_plan TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  c        cars%ROWTYPE;
  pr       car_pricing%ROWTYPE;
  v_hours  NUMERIC;
  v_units  INTEGER;
  v_rate   NUMERIC(12,2);
  v_rental NUMERIC(12,2);
  v_adv    NUMERIC(12,2);
  v_unit_label TEXT;
  v_formula TEXT;
  v_min_h  NUMERIC := fn_setting_num('min_rental_hours', 4);
BEGIN
  SELECT * INTO c FROM cars WHERE id = p_car_id;
  IF NOT FOUND OR c.status <> 'active' THEN
    RAISE EXCEPTION 'This car is not available for booking.' USING ERRCODE = 'CR404';
  END IF;
  IF c.availability <> 'available' THEN
    RAISE EXCEPTION 'This car is currently under maintenance or unavailable.' USING ERRCODE = 'CR409';
  END IF;
  SELECT * INTO pr FROM car_pricing WHERE car_id = p_car_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prices for this car have not been set yet.' USING ERRCODE = 'CR400';
  END IF;
  IF p_pickup IS NULL OR p_return IS NULL THEN
    RAISE EXCEPTION 'Pickup and return date/time are required.' USING ERRCODE = 'CR400';
  END IF;
  IF p_pickup <= now() THEN
    RAISE EXCEPTION 'Pickup time must be in the future.' USING ERRCODE = 'CR400';
  END IF;
  IF p_return <= p_pickup THEN
    RAISE EXCEPTION 'Return time must be after pickup time.' USING ERRCODE = 'CR400';
  END IF;

  v_hours := EXTRACT(EPOCH FROM (p_return - p_pickup)) / 3600.0;
  IF v_hours < v_min_h THEN
    RAISE EXCEPTION 'Minimum rental duration is % hours.', v_min_h USING ERRCODE = 'CR400';
  END IF;

  CASE p_plan
    WHEN 'hourly' THEN
      v_rate := pr.hourly_rate;  v_units := CEIL(v_hours);       v_unit_label := 'hour';
    WHEN 'half_day' THEN
      v_rate := pr.half_day_rate; v_units := CEIL(v_hours / 12); v_unit_label := '12-hour package';
    WHEN 'daily' THEN
      v_rate := pr.daily_rate;   v_units := CEIL(v_hours / 24);  v_unit_label := 'day';
    WHEN 'multi_day' THEN
      v_rate := pr.multi_day_rate; v_units := CEIL(v_hours / 24); v_unit_label := 'day (multi-day rate)';
      IF v_units < pr.multi_day_min_days THEN
        RAISE EXCEPTION 'Multi-day rate needs at least % days.', pr.multi_day_min_days USING ERRCODE = 'CR400';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unknown rate plan %.', p_plan USING ERRCODE = 'CR400';
  END CASE;

  IF v_rate IS NULL THEN
    RAISE EXCEPTION 'This rate plan is not offered for this car.' USING ERRCODE = 'CR400';
  END IF;

  v_rental := (v_units * v_rate)::NUMERIC(12,2);
  v_adv := CASE WHEN fn_setting(  'advance_mode') #>> '{}' = 'car' AND pr.advance_amount IS NOT NULL
                THEN pr.advance_amount ELSE fn_setting_num('default_advance', 500) END;
  v_adv := LEAST(v_adv, v_rental);
  v_formula := format('%s %s × ₹%s = ₹%s', v_units, v_unit_label || CASE WHEN v_units > 1 THEN 's' ELSE '' END,
                      to_char(v_rate, 'FM99999990.00'), to_char(v_rental, 'FM99999990.00'));

  RETURN jsonb_build_object(
    'car_id', c.id, 'car_name', c.name, 'rate_plan', p_plan,
    'pickup_at', p_pickup, 'return_at', p_return,
    'duration_hours', ROUND(v_hours, 2), 'units', v_units, 'unit_label', v_unit_label,
    'unit_rate', v_rate, 'formula', v_formula,
    'rates', jsonb_build_object('hourly', pr.hourly_rate, 'half_day', pr.half_day_rate, 'daily', pr.daily_rate,
                                'multi_day', pr.multi_day_rate, 'multi_day_min_days', pr.multi_day_min_days),
    'line_items', jsonb_build_array(
        jsonb_build_object('label', 'Rental charge', 'detail', v_formula, 'amount', v_rental, 'type', 'rental'),
        jsonb_build_object('label', 'Booking advance (pay now, part of rental)', 'amount', v_adv, 'type', 'advance'),
        jsonb_build_object('label', 'Rental balance (pay at pickup)', 'amount', v_rental - v_adv, 'type', 'balance'),
        jsonb_build_object('label', 'Refundable security deposit (collected at pickup)', 'amount', pr.deposit_amount, 'type', 'deposit')),
    'rental_amount', v_rental, 'advance_amount', v_adv, 'balance_amount', v_rental - v_adv,
    'deposit_amount', pr.deposit_amount,
    'policy', jsonb_build_object('grace_minutes', fn_setting_num('grace_minutes', 30),
                                 'late_fee_per_hour', fn_setting_num('late_fee_per_hour', 0),
                                 'min_rental_hours', v_min_h)
  );
END $$;

-- =====================================================================
-- AVAILABILITY
-- =====================================================================
-- Statuses that hold the car. payment_pending holds only until hold_expires_at.
CREATE OR REPLACE FUNCTION fn_car_has_conflict(p_car_id BIGINT, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ,
                                               p_exclude_booking BIGINT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM bookings b
     WHERE b.car_id = p_car_id
       AND b.id IS DISTINCT FROM p_exclude_booking
       AND b.pickup_at < p_to AND b.return_at > p_from
       AND ( b.status IN ('payment_under_review','confirmed','ready_for_pickup','active')
          OR (b.status = 'payment_pending' AND b.hold_expires_at > now()) ))
$$;

CREATE OR REPLACE FUNCTION fn_expire_holds() RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE r RECORD; n INTEGER := 0;
BEGIN
  FOR r IN SELECT id, customer_id, booking_ref FROM bookings
            WHERE status = 'payment_pending' AND hold_expires_at <= now() FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE bookings SET status = 'expired' WHERE id = r.id;
    INSERT INTO booking_status_history (booking_id, from_status, to_status, reason)
    VALUES (r.id, 'payment_pending', 'expired', 'Advance not received before the hold expired');
    PERFORM fn_notify(r.customer_id, format('Booking %s expired because the advance was not paid in time.', r.booking_ref),
                      '/account/bookings/' || r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- =====================================================================
-- CUSTOMER VERIFICATION
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_refresh_verification(p_user BIGINT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE v_total INT; v_appr INT; v_rej INT; v_status TEXT;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE status='approved'), count(*) FILTER (WHERE status='rejected')
    INTO v_total, v_appr, v_rej
    FROM customer_documents WHERE user_id = p_user AND is_current;
  v_status := CASE WHEN v_appr = 3 THEN 'approved'
                   WHEN v_rej > 0 THEN 'rejected'
                   WHEN v_total > 0 THEN 'pending'
                   ELSE 'not_submitted' END;
  UPDATE users SET verification_status = v_status WHERE id = p_user AND verification_status IS DISTINCT FROM v_status;
  RETURN v_status;
END $$;

-- registers a new upload; previous version of the same document type stops being current
CREATE OR REPLACE FUNCTION fn_add_document(p_user BIGINT, p_type TEXT, p_file_key TEXT, p_name TEXT,
                                           p_mime TEXT, p_size INT) RETURNS BIGINT
LANGUAGE plpgsql AS $$
DECLARE v_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM customer_documents WHERE user_id=p_user AND doc_type=p_type AND is_current AND status='approved') THEN
    RAISE EXCEPTION 'This document is already approved. Contact support to replace it.' USING ERRCODE = 'CR409';
  END IF;
  UPDATE customer_documents SET is_current = FALSE WHERE user_id = p_user AND doc_type = p_type AND is_current;
  INSERT INTO customer_documents (user_id, doc_type, file_key, original_name, mime_type, size_bytes)
  VALUES (p_user, p_type, p_file_key, p_name, p_mime, p_size) RETURNING id INTO v_id;
  PERFORM fn_refresh_verification(p_user);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION fn_review_document(p_doc BIGINT, p_admin BIGINT, p_decision TEXT, p_reason TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE d customer_documents%ROWTYPE; v_status TEXT;
BEGIN
  IF p_decision NOT IN ('approved','rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected.' USING ERRCODE = 'CR400';
  END IF;
  IF p_decision = 'rejected' AND COALESCE(trim(p_reason),'') = '' THEN
    RAISE EXCEPTION 'Please give a reason so the customer knows what to fix.' USING ERRCODE = 'CR400';
  END IF;
  SELECT * INTO d FROM customer_documents WHERE id = p_doc FOR UPDATE;
  IF NOT FOUND OR NOT d.is_current THEN
    RAISE EXCEPTION 'Document not found or replaced by a newer upload.' USING ERRCODE = 'CR404';
  END IF;
  UPDATE customer_documents
     SET status = p_decision, reject_reason = CASE WHEN p_decision='rejected' THEN p_reason END,
         reviewed_by = p_admin, reviewed_at = now()
   WHERE id = p_doc;
  v_status := fn_refresh_verification(d.user_id);
  PERFORM fn_notify(d.user_id,
     CASE WHEN p_decision = 'approved'
          THEN format('Your %s was approved.', replace(d.doc_type,'_',' '))
          ELSE format('Your %s was rejected: %s. Please upload it again.', replace(d.doc_type,'_',' '), p_reason) END,
     '/account/documents');
  IF v_status = 'approved' THEN
    PERFORM fn_notify(d.user_id, 'Your identity is verified. You can now request a booking.', '/cars');
  END IF;
  PERFORM fn_audit(p_admin, 'document_' || p_decision, 'customer_document', p_doc, jsonb_build_object('reason', p_reason));
  RETURN v_status;
END $$;

-- =====================================================================
-- BOOKINGS
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_valid_transition(p_from TEXT, p_to TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT (p_from, p_to) IN (
    ('requested','payment_pending'), ('requested','rejected'), ('requested','cancelled'),
    ('payment_pending','payment_under_review'), ('payment_pending','cancelled'),
    ('payment_pending','expired'), ('payment_pending','rejected'),
    ('payment_under_review','confirmed'), ('payment_under_review','payment_pending'),
    ('payment_under_review','rejected'), ('payment_under_review','cancelled'),
    ('confirmed','ready_for_pickup'), ('confirmed','active'), ('confirmed','cancelled'),
    ('ready_for_pickup','active'), ('ready_for_pickup','cancelled'),
    ('active','returned'), ('returned','completed'))
$$;

CREATE OR REPLACE FUNCTION fn_change_booking_status(p_booking BIGINT, p_to TEXT, p_actor BIGINT, p_reason TEXT DEFAULT NULL)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; v_verif TEXT; v_from TEXT;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404'; END IF;
  IF b.status = p_to THEN RETURN b; END IF;
  v_from := b.status;
  IF NOT fn_valid_transition(b.status, p_to) THEN
    RAISE EXCEPTION 'Cannot move booking from "%" to "%".', fn_status_label(b.status), fn_status_label(p_to)
      USING ERRCODE = 'CR409';
  END IF;
  IF p_to IN ('rejected','cancelled') AND COALESCE(trim(p_reason),'') = '' THEN
    RAISE EXCEPTION 'A reason is required.' USING ERRCODE = 'CR400';
  END IF;

  IF p_to = 'confirmed' THEN
    SELECT verification_status INTO v_verif FROM users WHERE id = b.customer_id;
    IF v_verif <> 'approved' THEN
      RAISE EXCEPTION 'Customer identity is not approved.' USING ERRCODE = 'CR409';
    END IF;
    IF b.amount_paid < b.advance_amount THEN
      RAISE EXCEPTION 'Advance payment (₹%) has not been verified yet.', b.advance_amount USING ERRCODE = 'CR409';
    END IF;
    PERFORM 1 FROM cars WHERE id = b.car_id FOR UPDATE;          -- serialise per car
    IF fn_car_has_conflict(b.car_id, b.pickup_at, b.return_at, b.id) THEN
      RAISE EXCEPTION 'The car is already held by another booking for these dates.' USING ERRCODE = 'CR409';
    END IF;
  END IF;

  UPDATE bookings
     SET status = p_to,
         hold_expires_at = CASE WHEN p_to = 'payment_pending'
                                THEN now() + make_interval(mins => fn_setting_num('hold_minutes',120)::INT)
                                ELSE hold_expires_at END,
         admin_message = CASE WHEN p_reason IS NOT NULL AND p_actor IS DISTINCT FROM b.customer_id
                              THEN p_reason ELSE admin_message END,
         cancel_requested = CASE WHEN p_to IN ('cancelled','rejected') THEN FALSE ELSE cancel_requested END
   WHERE id = p_booking RETURNING * INTO b;

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, reason)
  VALUES (p_booking, v_from, p_to, p_actor, p_reason);

  IF p_actor IS DISTINCT FROM b.customer_id THEN
    PERFORM fn_notify(b.customer_id,
      format('Booking %s is now %s.%s', b.booking_ref, fn_status_label(p_to),
             CASE WHEN p_reason IS NOT NULL THEN ' Note: ' || p_reason ELSE '' END),
      '/account/bookings/' || b.id);
  END IF;
  PERFORM fn_audit(p_actor, 'booking_status', 'booking', p_booking, jsonb_build_object('to', p_to, 'reason', p_reason));
  RETURN b;
END $$;

-- Creates a booking request atomically. The car row lock makes two
-- simultaneous requests for the same car run one after the other.
CREATE OR REPLACE FUNCTION fn_create_booking(p_customer BIGINT, p_car BIGINT, p_pickup TIMESTAMPTZ,
                                             p_return TIMESTAMPTZ, p_plan TEXT, p_note TEXT DEFAULT NULL)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE u users%ROWTYPE; q JSONB; b bookings%ROWTYPE;
BEGIN
  SELECT * INTO u FROM users WHERE id = p_customer;
  IF NOT FOUND OR u.role <> 'customer' OR u.account_status <> 'active' THEN
    RAISE EXCEPTION 'Only active customer accounts can book.' USING ERRCODE = 'CR403';
  END IF;
  IF u.verification_status <> 'approved' THEN
    RAISE EXCEPTION 'Your identity documents must be approved before you can book.' USING ERRCODE = 'CR403';
  END IF;

  PERFORM 1 FROM cars WHERE id = p_car FOR UPDATE;
  PERFORM fn_expire_holds();
  q := fn_calc_quote(p_car, p_pickup, p_return, p_plan);

  IF fn_car_has_conflict(p_car, p_pickup, p_return, NULL) THEN
    RAISE EXCEPTION 'Sorry, this car is already booked for part of that time. Please choose other dates.'
      USING ERRCODE = 'CR409';
  END IF;
  IF EXISTS (SELECT 1 FROM bookings WHERE customer_id = p_customer
              AND status = 'payment_pending' AND hold_expires_at > now()
            HAVING count(*) >= 3) THEN
    RAISE EXCEPTION 'You have too many unpaid requests. Pay or cancel one first.' USING ERRCODE = 'CR409';
  END IF;

  INSERT INTO bookings (booking_ref, customer_id, car_id, pickup_at, return_at, rate_plan, price_snapshot,
                        rental_amount, advance_amount, deposit_amount, status, hold_expires_at, customer_note)
  VALUES ('AYR' || to_char(now() AT TIME ZONE 'Asia/Kolkata','YYMM') || nextval('booking_ref_seq'),
          p_customer, p_car, p_pickup, p_return, p_plan, q,
          (q->>'rental_amount')::NUMERIC, (q->>'advance_amount')::NUMERIC, (q->>'deposit_amount')::NUMERIC,
          'payment_pending', now() + make_interval(mins => fn_setting_num('hold_minutes',120)::INT), p_note)
  RETURNING * INTO b;

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, reason) VALUES
    (b.id, NULL, 'requested', p_customer, 'Booking requested by customer'),
    (b.id, 'requested', 'payment_pending', p_customer, 'Awaiting booking advance');
  PERFORM fn_audit(p_customer, 'booking_created', 'booking', b.id, jsonb_build_object('ref', b.booking_ref));
  RETURN b;
END $$;

CREATE OR REPLACE FUNCTION fn_request_cancellation(p_booking BIGINT, p_customer BIGINT, p_reason TEXT)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking AND customer_id = p_customer FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404'; END IF;
  IF COALESCE(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Please tell us why.' USING ERRCODE='CR400'; END IF;
  -- nothing paid yet: cancel immediately
  IF b.status IN ('requested','payment_pending') THEN
    RETURN fn_change_booking_status(p_booking, 'cancelled', p_customer, 'Cancelled by customer: ' || p_reason);
  END IF;
  IF b.status NOT IN ('payment_under_review','confirmed','ready_for_pickup') THEN
    RAISE EXCEPTION 'This booking can no longer be cancelled online. Please call us.' USING ERRCODE = 'CR409';
  END IF;
  UPDATE bookings SET cancel_requested = TRUE, cancel_reason = p_reason WHERE id = p_booking RETURNING * INTO b;
  PERFORM fn_audit(p_customer, 'cancel_requested', 'booking', p_booking, jsonb_build_object('reason', p_reason));
  RETURN b;
END $$;

-- =====================================================================
-- PAYMENTS (manual UPI / PhonePe verification)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_submit_payment_evidence(p_booking BIGINT, p_user BIGINT, p_file_key TEXT, p_mime TEXT,
                                                      p_ref TEXT, p_amount NUMERIC, p_paid_at TIMESTAMPTZ)
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; v_id BIGINT;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking AND customer_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404'; END IF;
  IF b.status = 'payment_pending' AND b.hold_expires_at <= now() THEN
    PERFORM fn_expire_holds();
    RAISE EXCEPTION 'This request expired before payment proof was received. Please book again.' USING ERRCODE='CR409';
  END IF;
  IF b.status NOT IN ('payment_pending','payment_under_review','confirmed','ready_for_pickup','active','returned') THEN
    RAISE EXCEPTION 'Payments cannot be added to a % booking.', fn_status_label(b.status) USING ERRCODE = 'CR409';
  END IF;
  IF p_ref IS NOT NULL AND EXISTS (SELECT 1 FROM payment_evidence
                                    WHERE upper(upi_reference) = upper(p_ref) AND status IN ('pending','verified')) THEN
    RAISE EXCEPTION 'This UPI reference has already been submitted.' USING ERRCODE = 'CR409';
  END IF;
  IF EXISTS (SELECT 1 FROM payment_evidence WHERE booking_id = p_booking AND status = 'pending'
              AND created_at > now() - interval '2 minutes') THEN
    RAISE EXCEPTION 'A payment proof was just uploaded. Please wait for review.' USING ERRCODE = 'CR409';
  END IF;

  INSERT INTO payment_evidence (booking_id, uploaded_by, file_key, mime_type, upi_reference, claimed_amount, paid_at)
  VALUES (p_booking, p_user, p_file_key, p_mime, NULLIF(trim(p_ref),''), p_amount, p_paid_at) RETURNING id INTO v_id;

  IF b.status = 'payment_pending' THEN
    PERFORM fn_change_booking_status(p_booking, 'payment_under_review', p_user, 'Payment proof uploaded');
  END IF;
  PERFORM fn_audit(p_user, 'payment_evidence_uploaded', 'payment_evidence', v_id, jsonb_build_object('booking', p_booking));
  RETURN v_id;
END $$;

-- Admin decision on a payment proof. The screenshot alone never marks
-- anything paid: the admin must enter the amount seen in the bank/UPI app.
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

-- Cash / bank payment collected at the counter (e.g. rental balance at pickup)
CREATE OR REPLACE PROCEDURE pr_record_offline_payment(p_booking BIGINT, p_amount NUMERIC, p_method TEXT,
                                                      p_ref TEXT, p_notes TEXT, p_admin BIGINT)
LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Amount must be positive.' USING ERRCODE='CR400'; END IF;
  IF b.status NOT IN ('confirmed','ready_for_pickup','active','returned') THEN
    RAISE EXCEPTION 'Offline payments can be recorded only on confirmed or running bookings.' USING ERRCODE='CR409';
  END IF;
  IF b.amount_paid + p_amount > b.rental_amount + b.other_charges THEN
    RAISE EXCEPTION 'Amount exceeds the balance due (₹%).', b.rental_amount + b.other_charges - b.amount_paid
      USING ERRCODE='CR400';
  END IF;
  INSERT INTO payments (booking_id, kind, amount, method, reference, notes, recorded_by)
  VALUES (p_booking, CASE WHEN b.amount_paid + p_amount > b.rental_amount THEN 'other_charge' ELSE 'balance' END,
          p_amount, p_method, p_ref, p_notes, p_admin);
  UPDATE bookings SET amount_paid = amount_paid + p_amount WHERE id = p_booking;
  PERFORM fn_audit(p_admin, 'offline_payment', 'booking', p_booking, jsonb_build_object('amount', p_amount, 'method', p_method));
END $$;

-- =====================================================================
-- RETURN & LATE FEE
-- =====================================================================
CREATE OR REPLACE PROCEDURE pr_mark_returned(p_booking BIGINT, p_actual TIMESTAMPTZ, p_admin BIGINT, p_note TEXT)
LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; v_late_min NUMERIC; v_hours INT; v_fee NUMERIC(12,2) := 0;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404'; END IF;
  IF b.status <> 'active' THEN RAISE EXCEPTION 'Only active rentals can be returned.' USING ERRCODE='CR409'; END IF;
  p_actual := COALESCE(p_actual, now());
  v_late_min := EXTRACT(EPOCH FROM (p_actual - b.return_at))/60 - fn_setting_num('grace_minutes', 30);
  IF v_late_min > 0 AND fn_setting_num('late_fee_per_hour', 0) > 0 THEN
    v_hours := CEIL(v_late_min / 60);
    v_fee := v_hours * fn_setting_num('late_fee_per_hour', 0);
    UPDATE bookings
       SET other_charges = other_charges + v_fee,
           price_snapshot = jsonb_set(price_snapshot, '{line_items}',
               (price_snapshot->'line_items') || jsonb_build_array(jsonb_build_object(
                 'label','Late return fee', 'type','other',
                 'detail', format('%s late hour(s) after %s min grace × ₹%s', v_hours,
                                  fn_setting_num('grace_minutes',30), fn_setting_num('late_fee_per_hour',0)),
                 'amount', v_fee)))
     WHERE id = p_booking;
  END IF;
  UPDATE bookings SET actual_return_at = p_actual WHERE id = p_booking;
  PERFORM fn_change_booking_status(p_booking, 'returned', p_admin,
          COALESCE(p_note,'Car returned') || CASE WHEN v_fee > 0 THEN format(' (late fee ₹%s)', v_fee) ELSE '' END);
END $$;

-- =====================================================================
-- DEPOSIT LEDGER (deposit is never mixed with rental revenue)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_deposit_summary(p_booking BIGINT)
RETURNS TABLE (received NUMERIC, refunded NUMERIC, deducted NUMERIC, held NUMERIC, deposit_status TEXT)
LANGUAGE sql STABLE AS $$
  WITH t AS (
    SELECT COALESCE(sum(amount) FILTER (WHERE entry_type='received'),0)  AS rec,
           COALESCE(sum(amount) FILTER (WHERE entry_type='refund'),0)    AS ref,
           COALESCE(sum(amount) FILTER (WHERE entry_type='deduction'),0) AS ded
      FROM deposit_ledger WHERE booking_id = p_booking)
  SELECT t.rec, t.ref, t.ded, t.rec - t.ref - t.ded,
    CASE
      WHEN t.rec = 0 THEN CASE WHEN b.status IN ('confirmed','ready_for_pickup','active') AND b.deposit_amount > 0
                               THEN 'due' ELSE 'not_due' END
      WHEN t.rec - t.ref - t.ded > 0 AND t.ref + t.ded = 0 THEN 'received'
      WHEN t.rec - t.ref - t.ded > 0 THEN 'partially_refunded'
      WHEN t.ref = t.rec THEN 'refunded'
      WHEN t.ded = t.rec THEN 'deducted'
      ELSE 'partially_refunded' END
  FROM t, bookings b WHERE b.id = p_booking
$$;

CREATE OR REPLACE PROCEDURE pr_record_deposit_entry(p_booking BIGINT, p_type TEXT, p_amount NUMERIC,
                                                    p_method TEXT, p_reason TEXT, p_admin BIGINT)
LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; s RECORD;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE='CR404'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Amount must be positive.' USING ERRCODE='CR400'; END IF;
  IF COALESCE(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'A reason / note is required.' USING ERRCODE='CR400'; END IF;
  SELECT * INTO s FROM fn_deposit_summary(p_booking);
  IF p_type = 'received' THEN
    IF b.status NOT IN ('confirmed','ready_for_pickup','active') THEN
      RAISE EXCEPTION 'Deposit is collected only on confirmed or active bookings.' USING ERRCODE='CR409';
    END IF;
    IF s.received + p_amount > b.deposit_amount THEN
      RAISE EXCEPTION 'Total deposit cannot exceed ₹%.', b.deposit_amount USING ERRCODE='CR400';
    END IF;
  ELSIF p_type IN ('refund','deduction') THEN
    IF p_amount > s.held THEN
      RAISE EXCEPTION 'Only ₹% of deposit is currently held.', s.held USING ERRCODE='CR400';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown deposit entry type.' USING ERRCODE='CR400';
  END IF;
  INSERT INTO deposit_ledger (booking_id, entry_type, amount, method, reason, recorded_by)
  VALUES (p_booking, p_type, p_amount, p_method, p_reason, p_admin);
  IF p_type <> 'received' THEN
    PERFORM fn_notify(b.customer_id, format('Deposit %s of ₹%s recorded for %s: %s', p_type, p_amount, b.booking_ref, p_reason),
                      '/account/bookings/' || b.id);
  END IF;
  PERFORM fn_audit(p_admin, 'deposit_' || p_type, 'booking', p_booking, jsonb_build_object('amount', p_amount, 'reason', p_reason));
END $$;

-- =====================================================================
-- REPORTING VIEW & DASHBOARD
-- =====================================================================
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
            ELSE 'unpaid' END AS payment_status,
       d.received AS deposit_received, d.refunded AS deposit_refunded, d.deducted AS deposit_deducted,
       d.held AS deposit_held, d.deposit_status
  FROM bookings b
  JOIN users u ON u.id = b.customer_id
  JOIN cars  c ON c.id = b.car_id
  CROSS JOIN LATERAL fn_deposit_summary(b.id) d;

CREATE OR REPLACE FUNCTION fn_dashboard_stats() RETURNS JSONB
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'total_requests',   (SELECT count(*) FROM bookings),
    'confirmed',        (SELECT count(*) FROM bookings WHERE status IN ('confirmed','ready_for_pickup')),
    'active_rentals',   (SELECT count(*) FROM bookings WHERE status = 'active'),
    'available_cars',   (SELECT count(*) FROM cars c WHERE c.status='active' AND c.availability='available'
                           AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.car_id=c.id AND b.status='active')),
    'total_cars',       (SELECT count(*) FROM cars WHERE status <> 'archived'),
    'pending_documents',(SELECT count(*) FROM customer_documents WHERE is_current AND status='pending'),
    'pending_payments', (SELECT count(*) FROM payment_evidence WHERE status='pending'),
    'cancel_requests',  (SELECT count(*) FROM bookings WHERE cancel_requested),
    'revenue_collected',(SELECT COALESCE(sum(CASE WHEN kind='refund' THEN -amount ELSE amount END),0) FROM payments),
    'outstanding_balance',(SELECT COALESCE(sum(rental_amount+other_charges-amount_paid),0) FROM bookings
                           WHERE status IN ('confirmed','ready_for_pickup','active','returned')),
    'deposits_held',    (SELECT COALESCE(sum(held),0) FROM bookings b CROSS JOIN LATERAL fn_deposit_summary(b.id)),
    'deposits_due_refund',(SELECT COALESCE(sum(held),0) FROM bookings b CROSS JOIN LATERAL fn_deposit_summary(b.id)
                           WHERE b.status IN ('returned','completed','cancelled')))
$$;
