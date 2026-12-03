-- 005 · Offers & promotions managed by the admin.
--  * Automatic offers (no coupon code) apply by themselves when the car / dates match.
--  * Coupon offers apply when the customer types the code.
--  * One offer per booking — the biggest discount wins. The deposit is never discounted.
--  * The booking stores the discounted rental_amount, so advance, balance, payment checks,
--    revenue and reports keep working unchanged; the full breakdown is in price_snapshot.
SET search_path TO car_rental_database;

CREATE TABLE promotions (
  id                 BIGSERIAL PRIMARY KEY,
  title              VARCHAR(120) NOT NULL,
  subtitle           VARCHAR(200),
  description        TEXT,
  badge_text         VARCHAR(30),                       -- e.g. "15% OFF"; shown on the banner and car cards
  image_key          TEXT,                              -- uploads/public/promotions/...
  discount_type      VARCHAR(10) NOT NULL CHECK (discount_type IN ('percent', 'flat')),
  discount_value     NUMERIC(12,2) NOT NULL CHECK (discount_value > 0),
  max_discount       NUMERIC(12,2) CHECK (max_discount IS NULL OR max_discount > 0),   -- cap for % offers
  coupon_code        VARCHAR(30),                       -- NULL = automatic offer
  starts_at          TIMESTAMPTZ NOT NULL DEFAULT now(),-- offer is for PICKUPS in this period
  ends_at            TIMESTAMPTZ,
  min_days           INTEGER NOT NULL DEFAULT 0 CHECK (min_days BETWEEN 0 AND 365),
  car_ids            BIGINT[] NOT NULL DEFAULT '{}',    -- empty = every car
  pickup_weekdays    SMALLINT[] NOT NULL DEFAULT '{}',  -- ISO 1=Mon … 7=Sun; empty = any day
  first_booking_only BOOLEAN NOT NULL DEFAULT FALSE,
  usage_limit        INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  show_on_site       BOOLEAN NOT NULL DEFAULT TRUE,     -- FALSE = private coupon (share it on WhatsApp)
  sort_order         INTEGER NOT NULL DEFAULT 0,
  created_by         BIGINT REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT promotions_percent_chk CHECK (discount_type <> 'percent' OR discount_value <= 90),
  CONSTRAINT promotions_period_chk  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE UNIQUE INDEX ux_promotions_coupon ON promotions (upper(coupon_code)) WHERE coupon_code IS NOT NULL;
CREATE INDEX ix_promotions_live ON promotions (is_active, starts_at, ends_at);
CREATE TRIGGER t_promotions_upd BEFORE UPDATE ON promotions FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

ALTER TABLE bookings
  ADD COLUMN promotion_id    BIGINT REFERENCES promotions(id),
  ADD COLUMN discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);
CREATE INDEX ix_bookings_promotion ON bookings (promotion_id) WHERE promotion_id IS NOT NULL;

-- Why an offer does NOT apply (NULL = it applies). Used for coupon feedback too.
CREATE OR REPLACE FUNCTION fn_promo_check(p promotions, p_car BIGINT, p_pickup TIMESTAMPTZ, p_return TIMESTAMPTZ,
                                          p_customer BIGINT)
RETURNS TEXT LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_days INTEGER := CEIL(EXTRACT(EPOCH FROM (p_return - p_pickup)) / 86400.0);
  v_dow  INTEGER := EXTRACT(ISODOW FROM p_pickup AT TIME ZONE 'Asia/Kolkata');
  v_names TEXT[] := ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
BEGIN
  IF NOT p.is_active OR (p.ends_at IS NOT NULL AND now() > p.ends_at) THEN
    RETURN 'This offer has ended.';
  END IF;
  IF p_pickup < p.starts_at THEN
    RETURN format('This offer is for pickups from %s.', to_char(p.starts_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY'));
  END IF;
  IF p.ends_at IS NOT NULL AND p_pickup > p.ends_at THEN
    RETURN format('This offer is for pickups until %s.', to_char(p.ends_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY'));
  END IF;
  IF cardinality(p.car_ids) > 0 AND NOT (p_car = ANY (p.car_ids)) THEN
    RETURN 'This offer is not valid for this car.';
  END IF;
  IF p.min_days > 0 AND v_days < p.min_days THEN
    RETURN format('This offer needs a rental of at least %s days.', p.min_days);
  END IF;
  IF cardinality(p.pickup_weekdays) > 0 AND NOT (v_dow = ANY (p.pickup_weekdays)) THEN
    RETURN 'This offer is only for pickups on ' ||
           (SELECT string_agg(v_names[d], ', ' ORDER BY d) FROM unnest(p.pickup_weekdays) d) || '.';
  END IF;
  IF p.usage_limit IS NOT NULL AND (SELECT count(*) FROM bookings WHERE promotion_id = p.id
        AND status NOT IN ('cancelled', 'expired', 'rejected')) >= p.usage_limit THEN
    RETURN 'This offer has been fully used.';
  END IF;
  IF p.first_booking_only AND p_customer IS NOT NULL AND EXISTS (SELECT 1 FROM bookings WHERE customer_id = p_customer
        AND status NOT IN ('cancelled', 'expired', 'rejected')) THEN
    RETURN 'This offer is only for your first booking.';
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION fn_promo_amount(p promotions, p_gross NUMERIC) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$
  SELECT LEAST(p_gross, CASE WHEN p.discount_type = 'percent'
                             THEN LEAST(ROUND(p_gross * p.discount_value / 100, 0), COALESCE(p.max_discount, p_gross))
                             ELSE p.discount_value END)::NUMERIC(12,2);
$$;

-- fn_calc_quote + the best matching offer (automatic offers, plus the coupon if one is given).
CREATE OR REPLACE FUNCTION fn_quote_with_offer(p_car BIGINT, p_pickup TIMESTAMPTZ, p_return TIMESTAMPTZ, p_plan TEXT,
                                               p_customer BIGINT DEFAULT NULL, p_coupon TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  q JSONB := fn_calc_quote(p_car, p_pickup, p_return, p_plan);
  v_gross NUMERIC(12,2) := (q->>'rental_amount')::NUMERIC;
  v_code TEXT := NULLIF(upper(trim(p_coupon)), '');
  p promotions%ROWTYPE; best promotions%ROWTYPE; cp promotions%ROWTYPE;
  v_amt NUMERIC(12,2); v_best NUMERIC(12,2) := 0;
  v_reason TEXT; v_coupon_ok BOOLEAN := FALSE; v_coupon_msg TEXT;
  v_net NUMERIC(12,2); v_adv NUMERIC(12,2); li JSONB;
BEGIN
  FOR p IN SELECT * FROM promotions WHERE is_active AND coupon_code IS NULL ORDER BY sort_order, id LOOP
    IF fn_promo_check(p, p_car, p_pickup, p_return, p_customer) IS NULL THEN
      v_amt := fn_promo_amount(p, v_gross);
      IF v_amt > v_best THEN best := p; v_best := v_amt; END IF;
    END IF;
  END LOOP;

  IF v_code IS NOT NULL THEN
    SELECT * INTO cp FROM promotions WHERE upper(coupon_code) = v_code;
    IF NOT FOUND THEN
      v_coupon_msg := 'This coupon code is not valid.';
    ELSE
      v_reason := fn_promo_check(cp, p_car, p_pickup, p_return, p_customer);
      IF v_reason IS NOT NULL THEN
        v_coupon_msg := v_reason;
      ELSE
        v_amt := fn_promo_amount(cp, v_gross);
        IF v_amt >= v_best THEN best := cp; v_best := v_amt; v_coupon_ok := TRUE;
        ELSE v_coupon_msg := 'A better offer is already applied to this booking.';
        END IF;
      END IF;
    END IF;
  END IF;

  q := q || jsonb_build_object('gross_rental_amount', v_gross, 'discount_amount', 0, 'promotion', NULL);
  IF v_code IS NOT NULL THEN
    q := q || jsonb_build_object('coupon', jsonb_build_object('code', v_code, 'applied', v_coupon_ok, 'message', v_coupon_msg));
  END IF;
  IF best.id IS NULL OR v_best <= 0 THEN
    RETURN q;
  END IF;

  v_net := v_gross - v_best;
  v_adv := LEAST((q->>'advance_amount')::NUMERIC, v_net);
  li := jsonb_build_array(
    q->'line_items'->0,
    jsonb_build_object('label', 'Offer: ' || best.title, 'type', 'discount', 'amount', -v_best,
      'detail', CASE WHEN best.discount_type = 'percent' THEN to_char(best.discount_value, 'FM990.##') || '% off the rental'
                     ELSE '₹' || to_char(best.discount_value, 'FM99999990') || ' off the rental' END
                || CASE WHEN best.coupon_code IS NOT NULL THEN ' · coupon ' || upper(best.coupon_code) ELSE '' END),
    jsonb_build_object('label', 'Booking advance (pay now, part of rental)', 'amount', v_adv, 'type', 'advance'),
    jsonb_build_object('label', 'Rental balance (pay at pickup)', 'amount', v_net - v_adv, 'type', 'balance'),
    q->'line_items'->3);
  RETURN q || jsonb_build_object(
    'line_items', li, 'discount_amount', v_best,
    'rental_amount', v_net, 'advance_amount', v_adv, 'balance_amount', v_net - v_adv,
    'promotion', jsonb_build_object('id', best.id, 'title', best.title, 'coupon_code', best.coupon_code,
                                    'badge_text', best.badge_text));
END $$;

-- Booking now applies offers. Same rules as 003, plus the coupon and the offer lock.
DROP FUNCTION fn_create_booking(BIGINT, BIGINT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, BIGINT);
CREATE OR REPLACE FUNCTION fn_create_booking(p_customer BIGINT, p_car BIGINT, p_pickup TIMESTAMPTZ,
                                             p_return TIMESTAMPTZ, p_plan TEXT, p_note TEXT, p_terms_version_id BIGINT,
                                             p_coupon TEXT DEFAULT NULL)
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
  -- limited offers: lock them so two customers cannot both take the last use
  PERFORM 1 FROM promotions WHERE is_active AND (usage_limit IS NOT NULL OR first_booking_only) FOR UPDATE;
  PERFORM fn_expire_holds();
  q := fn_quote_with_offer(p_car, p_pickup, p_return, p_plan, p_customer, p_coupon);
  IF q ? 'coupon' AND NOT (q->'coupon'->>'applied')::BOOLEAN THEN
    RAISE EXCEPTION '%', q->'coupon'->>'message' USING ERRCODE = 'CR400';
  END IF;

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
                        terms_version_id, terms_accepted_at, promotion_id, discount_amount)
  VALUES ('AYR' || to_char(now() AT TIME ZONE 'Asia/Kolkata','YYMM') || nextval('booking_ref_seq'),
          p_customer, p_car, p_pickup, p_return, p_plan, q,
          (q->>'rental_amount')::NUMERIC, (q->>'advance_amount')::NUMERIC, (q->>'deposit_amount')::NUMERIC,
          'payment_pending', now() + make_interval(mins => fn_setting_num('hold_minutes',120)::INT), p_note,
          v_terms, now(), NULLIF(q->'promotion'->>'id', '')::BIGINT, (q->>'discount_amount')::NUMERIC)
  RETURNING * INTO b;

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, reason) VALUES
    (b.id, NULL, 'requested', p_customer, 'Booking requested by customer'),
    (b.id, 'requested', 'payment_pending', p_customer, 'Awaiting booking advance');
  PERFORM fn_audit(p_customer, 'booking_created', 'booking', b.id,
                   jsonb_build_object('ref', b.booking_ref, 'terms_version', (SELECT version FROM terms_versions WHERE id = v_terms),
                                      'promotion_id', b.promotion_id, 'discount', b.discount_amount));
  RETURN b;
END $$;
