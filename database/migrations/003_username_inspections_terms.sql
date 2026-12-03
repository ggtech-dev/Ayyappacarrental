-- =====================================================================
-- 003 · Username + date-of-birth login/reset, pickup/return inspections
--       with photo & video gallery, versioned Terms & Conditions
-- =====================================================================
SET search_path TO car_rental_database;

-- =====================================================================
-- 1. USERNAME + DATE OF BIRTH
-- =====================================================================
ALTER TABLE users
  ADD COLUMN username           VARCHAR(30),
  ADD COLUMN date_of_birth      DATE,
  ADD COLUMN reset_fail_count   SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN reset_locked_until TIMESTAMPTZ;

-- existing accounts get a temporary username (admin can tell them / create-admin can change it)
UPDATE users SET username = CASE WHEN role = 'admin' THEN 'admin' || CASE WHEN id = (SELECT min(id) FROM users WHERE role='admin') THEN '' ELSE id::text END
                                 ELSE 'user' || id END
 WHERE username IS NULL;
ALTER TABLE users ALTER COLUMN username SET NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_username_chk CHECK (username ~ '^[a-z0-9_.]{4,30}$');
CREATE UNIQUE INDEX ux_users_username ON users (username);

-- Forgot password: mobile + date of birth must match. Returns 'ok' or 'invalid'.
-- Wrong attempts are counted (not rolled back) and lock the account's reset for 30 min after 5.
CREATE OR REPLACE FUNCTION fn_reset_password_by_dob(p_phone TEXT, p_dob DATE, p_new_hash TEXT, p_ip TEXT DEFAULT NULL)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE u users%ROWTYPE;
BEGIN
  SELECT * INTO u FROM users WHERE phone = regexp_replace(p_phone, '^\+91', '') FOR UPDATE;
  IF NOT FOUND THEN RETURN 'invalid'; END IF;
  IF u.reset_locked_until IS NOT NULL AND u.reset_locked_until > now() THEN
    RAISE EXCEPTION 'Too many wrong attempts. Try again after %, or call us.',
      to_char(u.reset_locked_until AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM') USING ERRCODE = 'CR429';
  END IF;
  IF u.date_of_birth IS NULL OR u.date_of_birth <> p_dob OR u.account_status <> 'active' THEN
    UPDATE users SET reset_fail_count = reset_fail_count + 1,
           reset_locked_until = CASE WHEN reset_fail_count + 1 >= 5 THEN now() + interval '30 minutes' END
     WHERE id = u.id;
    PERFORM fn_audit(NULL, 'password_reset_failed', 'user', u.id, NULL, p_ip);
    RETURN 'invalid';
  END IF;
  UPDATE users SET password_hash = p_new_hash, reset_fail_count = 0, reset_locked_until = NULL WHERE id = u.id;
  UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = u.id AND revoked_at IS NULL;   -- sign out everywhere
  PERFORM fn_notify(u.id, 'Your password was changed. If this was not you, call us immediately.');
  PERFORM fn_audit(u.id, 'password_reset', 'user', u.id, NULL, p_ip);
  RETURN 'ok';
END $$;

-- =====================================================================
-- 2. TERMS & CONDITIONS (versioned)
-- =====================================================================
CREATE TABLE terms_versions (
  id            BIGSERIAL PRIMARY KEY,
  version       INTEGER NOT NULL UNIQUE,
  title         VARCHAR(160) NOT NULL,
  content       TEXT NOT NULL,
  change_note   VARCHAR(300),
  is_current    BOOLEAN NOT NULL DEFAULT FALSE,
  published_by  BIGINT REFERENCES users(id),
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_terms_current ON terms_versions (is_current) WHERE is_current;

ALTER TABLE bookings
  ADD COLUMN terms_version_id  BIGINT REFERENCES terms_versions(id),
  ADD COLUMN terms_accepted_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION fn_publish_terms(p_title TEXT, p_content TEXT, p_note TEXT, p_admin BIGINT)
RETURNS terms_versions LANGUAGE plpgsql AS $$
DECLARE t terms_versions%ROWTYPE;
BEGIN
  IF length(trim(COALESCE(p_content,''))) < 50 THEN
    RAISE EXCEPTION 'Terms are too short.' USING ERRCODE = 'CR400';
  END IF;
  PERFORM 1 FROM terms_versions FOR UPDATE;          -- one publisher at a time
  UPDATE terms_versions SET is_current = FALSE WHERE is_current;
  INSERT INTO terms_versions (version, title, content, change_note, is_current, published_by)
  VALUES ((SELECT COALESCE(max(version),0)+1 FROM terms_versions), trim(p_title), trim(p_content), NULLIF(trim(p_note),''), TRUE, p_admin)
  RETURNING * INTO t;
  PERFORM fn_audit(p_admin, 'terms_published', 'terms', t.id, jsonb_build_object('version', t.version));
  RETURN t;
END $$;

INSERT INTO terms_versions (version, title, is_current, change_note, content) VALUES (1, 'Rental Terms & Conditions', TRUE, 'Initial version',
$T$1. Eligibility and drivers
Only the customer whose identity documents were verified may drive the car. The driver must hold a valid Indian driving licence and carry the original licence during the rental. Sub-letting the car or letting any other person drive is not allowed.

2. Booking, advance and balance
The booking advance confirms the reservation and is part of the rental charge. The remaining rental balance is paid at pickup. Prices shown at the time of booking are final for that booking.

3. Security deposit
A refundable security deposit is collected at pickup. It is returned after the car is returned, inspected and all dues are cleared. Deductions are made only for damage, missing items, fuel shortfall, traffic fines, tolls or other charges under these terms, and each deduction is recorded with a reason.

4. Pickup and return inspection
The car's condition, odometer reading and fuel level are recorded with photos and videos at pickup and at return. The customer should review and confirm these records. Damage not recorded at pickup is treated as occurring during the rental.

5. Fuel
The car must be returned with the same fuel level as at pickup. Any shortfall is charged at the current fuel price plus a refuelling service fee.

6. Kilometre limits
Usage limits, if any, are as communicated for the booking. Extra kilometres may be charged at the rate informed at booking.

7. Late return
Returns after the grace period are charged a late fee per hour as shown on the booking. Returns more than 12 hours late without informing us may be reported as unauthorised use.

8. Damage, accidents and breakdown
Inform us immediately of any accident, damage or breakdown. The customer is responsible for damage caused during the rental up to the amount not covered by insurance, including towing and loss of rental days. Do not get repairs done without our approval.

9. Traffic fines, tolls and challans
All traffic violations, challans, tolls and parking charges during the rental period are the customer's responsibility, even if received after the rental ends.

10. Prohibited use
No driving under the influence of alcohol or drugs, racing, off-roading (except vehicles marked 4x4 with permission), carrying goods for hire, overloading, smoking inside the car, or taking the car outside the agreed area without written permission.

11. Cancellation
Cancellations follow the cancellation policy shown at booking.

12. Privacy
Identity documents and inspection media are stored privately and used only for verification, the rental and resolving disputes.

13. Acceptance
By ticking "I accept" while booking, the customer agrees to the version of these terms shown at that time.$T$);

-- booking now requires acceptance of the CURRENT terms version
DROP FUNCTION fn_create_booking(BIGINT, BIGINT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT);
CREATE OR REPLACE FUNCTION fn_create_booking(p_customer BIGINT, p_car BIGINT, p_pickup TIMESTAMPTZ,
                                             p_return TIMESTAMPTZ, p_plan TEXT, p_note TEXT, p_terms_version_id BIGINT)
RETURNS bookings LANGUAGE plpgsql AS $$
DECLARE u users%ROWTYPE; q JSONB; b bookings%ROWTYPE; v_terms BIGINT;
BEGIN
  SELECT * INTO u FROM users WHERE id = p_customer;
  IF NOT FOUND OR u.role <> 'customer' OR u.account_status <> 'active' THEN
    RAISE EXCEPTION 'Only active customer accounts can book.' USING ERRCODE = 'CR403';
  END IF;
  IF u.verification_status <> 'approved' THEN
    RAISE EXCEPTION 'Your identity documents must be approved before you can book.' USING ERRCODE = 'CR403';
  END IF;
  SELECT id INTO v_terms FROM terms_versions WHERE is_current;
  IF p_terms_version_id IS NULL THEN
    RAISE EXCEPTION 'Please accept the Terms & Conditions to book.' USING ERRCODE = 'CR400';
  END IF;
  IF p_terms_version_id IS DISTINCT FROM v_terms THEN
    RAISE EXCEPTION 'The Terms & Conditions were updated. Please read and accept the latest version.' USING ERRCODE = 'CR409';
  END IF;

  PERFORM 1 FROM cars WHERE id = p_car FOR UPDATE;
  PERFORM fn_expire_holds();
  q := fn_calc_quote(p_car, p_pickup, p_return, p_plan);

  IF fn_car_has_conflict(p_car, p_pickup, p_return, NULL) THEN
    RAISE EXCEPTION 'Sorry, this car is already booked for part of that time. Please choose other dates.'
      USING ERRCODE = 'CR409';
  END IF;
  IF (SELECT count(*) FROM bookings WHERE customer_id = p_customer
        AND status = 'payment_pending' AND hold_expires_at > now()) >= 3 THEN
    RAISE EXCEPTION 'You have too many unpaid requests. Pay or cancel one first.' USING ERRCODE = 'CR409';
  END IF;

  INSERT INTO bookings (booking_ref, customer_id, car_id, pickup_at, return_at, rate_plan, price_snapshot,
                        rental_amount, advance_amount, deposit_amount, status, hold_expires_at, customer_note,
                        terms_version_id, terms_accepted_at)
  VALUES ('AYR' || to_char(now() AT TIME ZONE 'Asia/Kolkata','YYMM') || nextval('booking_ref_seq'),
          p_customer, p_car, p_pickup, p_return, p_plan, q,
          (q->>'rental_amount')::NUMERIC, (q->>'advance_amount')::NUMERIC, (q->>'deposit_amount')::NUMERIC,
          'payment_pending', now() + make_interval(mins => fn_setting_num('hold_minutes',120)::INT), p_note,
          v_terms, now())
  RETURNING * INTO b;

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, reason) VALUES
    (b.id, NULL, 'requested', p_customer, 'Booking requested by customer'),
    (b.id, 'requested', 'payment_pending', p_customer, 'Awaiting booking advance');
  PERFORM fn_audit(p_customer, 'booking_created', 'booking', b.id,
                   jsonb_build_object('ref', b.booking_ref, 'terms_version', (SELECT version FROM terms_versions WHERE id = v_terms)));
  RETURN b;
END $$;

-- =====================================================================
-- 3. PICKUP / RETURN INSPECTIONS + PHOTO/VIDEO GALLERY
-- =====================================================================
CREATE TABLE booking_inspections (
  id                 BIGSERIAL PRIMARY KEY,
  booking_id         BIGINT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  stage              VARCHAR(10) NOT NULL CHECK (stage IN ('pickup','return')),
  odometer_km        INTEGER CHECK (odometer_km BETWEEN 0 AND 2000000),
  fuel_level         VARCHAR(5) CHECK (fuel_level IN ('empty','1/4','1/2','3/4','full')),
  notes              TEXT,
  recorded_by        BIGINT REFERENCES users(id),
  recorded_at        TIMESTAMPTZ,
  customer_response  VARCHAR(10) CHECK (customer_response IN ('agreed','disputed')),
  customer_note      TEXT,
  customer_responded_at TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (booking_id, stage)
);
CREATE TRIGGER t_inspections_upd BEFORE UPDATE ON booking_inspections FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE inspection_media (
  id             BIGSERIAL PRIMARY KEY,
  inspection_id  BIGINT NOT NULL REFERENCES booking_inspections(id) ON DELETE CASCADE,
  media_type     VARCHAR(10) NOT NULL CHECK (media_type IN ('photo','video')),
  file_key       TEXT NOT NULL,
  mime_type      VARCHAR(80) NOT NULL,
  size_bytes     BIGINT NOT NULL,
  caption        VARCHAR(200),
  uploaded_by    BIGINT REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_media_inspection ON inspection_media (inspection_id, created_at);

-- creates the inspection row on first use; validates the booking stage
CREATE OR REPLACE FUNCTION fn_get_or_create_inspection(p_booking BIGINT, p_stage TEXT) RETURNS booking_inspections
LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; i booking_inspections%ROWTYPE;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404'; END IF;
  IF p_stage = 'pickup' AND b.status NOT IN ('confirmed','ready_for_pickup','active') THEN
    RAISE EXCEPTION 'Pickup inspection is for confirmed bookings (this one is %).', fn_status_label(b.status) USING ERRCODE = 'CR409';
  ELSIF p_stage = 'return' AND b.status NOT IN ('active','returned') THEN
    RAISE EXCEPTION 'Return inspection is for active rentals (this one is %).', fn_status_label(b.status) USING ERRCODE = 'CR409';
  ELSIF p_stage NOT IN ('pickup','return') THEN
    RAISE EXCEPTION 'Unknown inspection stage.' USING ERRCODE = 'CR400';
  END IF;
  INSERT INTO booking_inspections (booking_id, stage) VALUES (p_booking, p_stage)
  ON CONFLICT (booking_id, stage) DO NOTHING;
  SELECT * INTO i FROM booking_inspections WHERE booking_id = p_booking AND stage = p_stage FOR UPDATE;
  RETURN i;
END $$;

-- save odometer / fuel / notes (re-saving after the customer responded asks them to confirm again)
CREATE OR REPLACE PROCEDURE pr_save_inspection(p_booking BIGINT, p_stage TEXT, p_odometer INTEGER, p_fuel TEXT,
                                               p_notes TEXT, p_admin BIGINT)
LANGUAGE plpgsql AS $$
DECLARE i booking_inspections%ROWTYPE; v_pick INTEGER; v_cust BIGINT; v_ref TEXT;
BEGIN
  i := fn_get_or_create_inspection(p_booking, p_stage);
  IF p_odometer IS NULL OR p_fuel IS NULL THEN
    RAISE EXCEPTION 'Odometer reading and fuel level are required.' USING ERRCODE = 'CR400';
  END IF;
  IF p_stage = 'return' THEN
    SELECT odometer_km INTO v_pick FROM booking_inspections WHERE booking_id = p_booking AND stage = 'pickup';
    IF v_pick IS NULL THEN
      RAISE EXCEPTION 'Record the pickup inspection first.' USING ERRCODE = 'CR409';
    END IF;
    IF p_odometer < v_pick THEN
      RAISE EXCEPTION 'Return odometer (% km) cannot be less than pickup odometer (% km).', p_odometer, v_pick USING ERRCODE = 'CR400';
    END IF;
  END IF;
  UPDATE booking_inspections
     SET odometer_km = p_odometer, fuel_level = p_fuel, notes = NULLIF(trim(p_notes),''),
         recorded_by = p_admin, recorded_at = now(),
         customer_response = NULL, customer_note = NULL, customer_responded_at = NULL
   WHERE id = i.id;
  SELECT customer_id, booking_ref INTO v_cust, v_ref FROM bookings WHERE id = p_booking;
  PERFORM fn_notify(v_cust, format('Please review the %s condition record (photos, odometer, fuel) for %s.', p_stage, v_ref),
                    '/account/bookings/' || p_booking);
  PERFORM fn_audit(p_admin, 'inspection_saved', 'booking', p_booking,
                   jsonb_build_object('stage', p_stage, 'odometer', p_odometer, 'fuel', p_fuel));
END $$;

CREATE OR REPLACE FUNCTION fn_add_inspection_media(p_booking BIGINT, p_stage TEXT, p_type TEXT, p_file_key TEXT,
                                                   p_mime TEXT, p_size BIGINT, p_caption TEXT, p_admin BIGINT)
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE i booking_inspections%ROWTYPE; v_id BIGINT;
BEGIN
  i := fn_get_or_create_inspection(p_booking, p_stage);
  IF i.customer_response IS NOT NULL THEN
    RAISE EXCEPTION 'The customer already responded to this record. Re-save the inspection details first to reopen it.' USING ERRCODE = 'CR409';
  END IF;
  IF (SELECT count(*) FROM inspection_media WHERE inspection_id = i.id) >= 60 THEN
    RAISE EXCEPTION 'Maximum 60 photos/videos per inspection.' USING ERRCODE = 'CR400';
  END IF;
  INSERT INTO inspection_media (inspection_id, media_type, file_key, mime_type, size_bytes, caption, uploaded_by)
  VALUES (i.id, p_type, p_file_key, p_mime, p_size, NULLIF(trim(p_caption),''), p_admin) RETURNING id INTO v_id;
  PERFORM fn_audit(p_admin, 'inspection_media_added', 'booking', p_booking, jsonb_build_object('stage', p_stage, 'type', p_type));
  RETURN v_id;
END $$;

-- evidence the customer has already confirmed can never be deleted
CREATE OR REPLACE FUNCTION fn_delete_inspection_media(p_media BIGINT, p_admin BIGINT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE m RECORD;
BEGIN
  SELECT im.id, im.file_key, bi.booking_id, bi.stage, bi.customer_response INTO m
    FROM inspection_media im JOIN booking_inspections bi ON bi.id = im.inspection_id WHERE im.id = p_media FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Media not found.' USING ERRCODE = 'CR404'; END IF;
  IF m.customer_response IS NOT NULL THEN
    RAISE EXCEPTION 'This evidence was already reviewed by the customer and cannot be deleted.' USING ERRCODE = 'CR409';
  END IF;
  DELETE FROM inspection_media WHERE id = p_media;
  PERFORM fn_audit(p_admin, 'inspection_media_deleted', 'booking', m.booking_id, jsonb_build_object('stage', m.stage, 'media', p_media));
  RETURN m.file_key;
END $$;

-- customer agrees with (or disputes) the recorded condition
CREATE OR REPLACE PROCEDURE pr_customer_respond_inspection(p_booking BIGINT, p_stage TEXT, p_customer BIGINT,
                                                           p_response TEXT, p_note TEXT)
LANGUAGE plpgsql AS $$
DECLARE i booking_inspections%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM bookings WHERE id = p_booking AND customer_id = p_customer) THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'CR404';
  END IF;
  SELECT * INTO i FROM booking_inspections WHERE booking_id = p_booking AND stage = p_stage FOR UPDATE;
  IF NOT FOUND OR i.recorded_at IS NULL OR NOT EXISTS (SELECT 1 FROM inspection_media WHERE inspection_id = i.id) THEN
    RAISE EXCEPTION 'This inspection is not ready for review yet.' USING ERRCODE = 'CR409';
  END IF;
  IF p_response NOT IN ('agreed','disputed') THEN RAISE EXCEPTION 'Invalid response.' USING ERRCODE = 'CR400'; END IF;
  IF p_response = 'disputed' AND COALESCE(trim(p_note),'') = '' THEN
    RAISE EXCEPTION 'Please describe what is wrong or missing.' USING ERRCODE = 'CR400';
  END IF;
  UPDATE booking_inspections SET customer_response = p_response, customer_note = NULLIF(trim(p_note),''),
         customer_responded_at = now() WHERE id = i.id;
  PERFORM fn_audit(p_customer, 'inspection_' || p_response, 'booking', p_booking, jsonb_build_object('stage', p_stage, 'note', p_note));
END $$;

-- Business rule: hand-over needs a complete pickup record; return needs a complete return record.
CREATE OR REPLACE FUNCTION trg_booking_inspection_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_stage TEXT;
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  v_stage := CASE NEW.status WHEN 'active' THEN 'pickup' WHEN 'returned' THEN 'return' END;
  IF v_stage IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (
      SELECT 1 FROM booking_inspections bi
       WHERE bi.booking_id = NEW.id AND bi.stage = v_stage
         AND bi.odometer_km IS NOT NULL AND bi.fuel_level IS NOT NULL
         AND EXISTS (SELECT 1 FROM inspection_media m WHERE m.inspection_id = bi.id AND m.media_type = 'photo')) THEN
    RAISE EXCEPTION 'Complete the % inspection first: odometer, fuel level and at least one photo.', v_stage
      USING ERRCODE = 'CR409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER t_bookings_inspection_gate BEFORE UPDATE OF status ON bookings
  FOR EACH ROW EXECUTE FUNCTION trg_booking_inspection_gate();

-- one row per booking for the admin gallery
CREATE OR REPLACE VIEW v_inspection_summary AS
SELECT b.id AS booking_id, b.booking_ref, b.status, fn_status_label(b.status) AS status_label,
       b.customer_id, u.full_name AS customer_name, u.phone AS customer_phone,
       b.car_id, c.name AS car_name, c.registration_no, b.pickup_at, b.return_at,
       p.odometer_km AS pickup_km, p.fuel_level AS pickup_fuel, p.recorded_at AS pickup_recorded_at,
       p.customer_response AS pickup_response,
       (SELECT count(*) FROM inspection_media m WHERE m.inspection_id = p.id)::INT AS pickup_media,
       r.odometer_km AS return_km, r.fuel_level AS return_fuel, r.recorded_at AS return_recorded_at,
       r.customer_response AS return_response,
       (SELECT count(*) FROM inspection_media m WHERE m.inspection_id = r.id)::INT AS return_media,
       CASE WHEN r.odometer_km IS NOT NULL AND p.odometer_km IS NOT NULL THEN r.odometer_km - p.odometer_km END AS km_driven,
       (SELECT m.id FROM inspection_media m WHERE m.inspection_id IN (p.id, r.id) AND m.media_type='photo'
         ORDER BY m.created_at LIMIT 1) AS cover_media_id,
       CASE
         WHEN b.status IN ('confirmed','ready_for_pickup') AND (p.recorded_at IS NULL) THEN 'pickup_due'
         WHEN b.status = 'active' AND r.recorded_at IS NULL THEN 'return_due'
         WHEN p.customer_response = 'disputed' OR r.customer_response = 'disputed' THEN 'disputed'
         WHEN (p.recorded_at IS NOT NULL AND p.customer_response IS NULL) OR (r.recorded_at IS NOT NULL AND r.customer_response IS NULL) THEN 'awaiting_customer'
         WHEN p.id IS NOT NULL OR r.id IS NOT NULL THEN 'complete'
         ELSE 'none' END AS inspection_state
  FROM bookings b
  JOIN users u ON u.id = b.customer_id
  JOIN cars  c ON c.id = b.car_id
  LEFT JOIN booking_inspections p ON p.booking_id = b.id AND p.stage = 'pickup'
  LEFT JOIN booking_inspections r ON r.booking_id = b.id AND r.stage = 'return';
