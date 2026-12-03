-- =====================================================================
-- Ayyappa Car Rental Services — core schema
-- Schema : car_rental_database      Owner : car_rental
-- All business times are TIMESTAMPTZ; sessions run in Asia/Kolkata.
-- =====================================================================
SET search_path TO car_rental_database;

-- ---------- generic helpers ----------
CREATE OR REPLACE FUNCTION trg_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------- users & auth ----------
CREATE TABLE users (
  id                  BIGSERIAL PRIMARY KEY,
  full_name           VARCHAR(120) NOT NULL,
  email               VARCHAR(160),
  phone               VARCHAR(20),
  password_hash       TEXT NOT NULL,
  role                VARCHAR(20) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  account_status      VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','blocked')),
  verification_status VARCHAR(20) NOT NULL DEFAULT 'not_submitted'
                      CHECK (verification_status IN ('not_submitted','pending','approved','rejected')),
  verification_note   TEXT,
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_contact_chk CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX ux_users_email ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX ux_users_phone ON users (phone) WHERE phone IS NOT NULL;
CREATE INDEX ix_users_verif ON users (verification_status) WHERE role = 'customer';
CREATE TRIGGER t_users_upd BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE refresh_tokens (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_refresh_user ON refresh_tokens (user_id);

CREATE TABLE password_resets (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- identity documents ----------
CREATE TABLE customer_documents (
  id             BIGSERIAL PRIMARY KEY,
  user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type       VARCHAR(30) NOT NULL CHECK (doc_type IN ('aadhaar','driving_licence','pan')),
  file_key       TEXT NOT NULL,              -- private storage key, never a public URL
  original_name  VARCHAR(200),
  mime_type      VARCHAR(80) NOT NULL,
  size_bytes     INTEGER NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reject_reason  TEXT,
  is_current     BOOLEAN NOT NULL DEFAULT TRUE,
  reviewed_by    BIGINT REFERENCES users(id),
  reviewed_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_doc_current ON customer_documents (user_id, doc_type) WHERE is_current;
CREATE INDEX ix_doc_status ON customer_documents (status) WHERE is_current;
CREATE TRIGGER t_docs_upd BEFORE UPDATE ON customer_documents FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ---------- fleet ----------
CREATE TABLE cars (
  id               BIGSERIAL PRIMARY KEY,
  name             VARCHAR(120) NOT NULL,
  make             VARCHAR(60),
  model            VARCHAR(60),
  vehicle_type     VARCHAR(40),             -- Hatchback / Sedan / SUV / MUV ...
  registration_no  VARCHAR(30),             -- admin-only
  seats            SMALLINT NOT NULL CHECK (seats BETWEEN 1 AND 60),
  transmission     VARCHAR(20),
  fuel_type        VARCHAR(20),
  luggage_capacity VARCHAR(60),
  description      TEXT,
  features         TEXT[] NOT NULL DEFAULT '{}',
  status           VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','archived')),
  availability     VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (availability IN ('available','maintenance','unavailable')),
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_cars_reg ON cars (upper(registration_no)) WHERE registration_no IS NOT NULL;
CREATE INDEX ix_cars_status ON cars (status, availability);
CREATE TRIGGER t_cars_upd BEFORE UPDATE ON cars FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE car_images (
  id          BIGSERIAL PRIMARY KEY,
  car_id      BIGINT NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  file_key    TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_car_images_car ON car_images (car_id, sort_order);

CREATE TABLE car_pricing (
  car_id              BIGINT PRIMARY KEY REFERENCES cars(id) ON DELETE CASCADE,
  hourly_rate         NUMERIC(12,2) CHECK (hourly_rate    >= 0),
  half_day_rate       NUMERIC(12,2) CHECK (half_day_rate  >= 0),   -- 12-hour package
  daily_rate          NUMERIC(12,2) CHECK (daily_rate     >= 0),   -- 24 hours
  multi_day_rate      NUMERIC(12,2) CHECK (multi_day_rate >= 0),   -- per day when days >= multi_day_min_days
  multi_day_min_days  SMALLINT NOT NULL DEFAULT 3 CHECK (multi_day_min_days >= 2),
  deposit_amount      NUMERIC(12,2) NOT NULL DEFAULT 10000.00 CHECK (deposit_amount >= 0),
  advance_amount      NUMERIC(12,2) CHECK (advance_amount >= 0),   -- used only when advance_mode = 'car'
  updated_by          BIGINT REFERENCES users(id),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER t_pricing_upd BEFORE UPDATE ON car_pricing FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ---------- settings ----------
CREATE TABLE app_settings (
  key         VARCHAR(60) PRIMARY KEY,
  value       JSONB NOT NULL,
  is_public   BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by  BIGINT REFERENCES users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER t_settings_upd BEFORE UPDATE ON app_settings FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ---------- bookings ----------
CREATE SEQUENCE booking_ref_seq START 1001;

CREATE TABLE bookings (
  id                BIGSERIAL PRIMARY KEY,
  booking_ref       VARCHAR(20) NOT NULL UNIQUE,
  customer_id       BIGINT NOT NULL REFERENCES users(id),
  car_id            BIGINT NOT NULL REFERENCES cars(id),
  pickup_at         TIMESTAMPTZ NOT NULL,
  return_at         TIMESTAMPTZ NOT NULL,
  rate_plan         VARCHAR(20) NOT NULL CHECK (rate_plan IN ('hourly','half_day','daily','multi_day')),
  price_snapshot    JSONB NOT NULL,          -- frozen quote: rates, formula, line items
  rental_amount     NUMERIC(12,2) NOT NULL,
  advance_amount    NUMERIC(12,2) NOT NULL,
  deposit_amount    NUMERIC(12,2) NOT NULL,  -- refundable, never revenue
  other_charges     NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_paid       NUMERIC(12,2) NOT NULL DEFAULT 0,   -- verified rental payments only (no deposit)
  status            VARCHAR(30) NOT NULL DEFAULT 'requested',
  hold_expires_at   TIMESTAMPTZ,
  actual_return_at  TIMESTAMPTZ,
  cancel_requested  BOOLEAN NOT NULL DEFAULT FALSE,
  cancel_reason     TEXT,
  admin_message     TEXT,
  customer_note     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT bookings_status_chk CHECK (status IN ('requested','payment_pending','payment_under_review','confirmed',
        'ready_for_pickup','active','returned','completed','rejected','cancelled','expired')),
  CONSTRAINT bookings_period_chk CHECK (return_at > pickup_at)
);
CREATE INDEX ix_bookings_car_period ON bookings (car_id, pickup_at, return_at);
CREATE INDEX ix_bookings_customer   ON bookings (customer_id, created_at DESC);
CREATE INDEX ix_bookings_status     ON bookings (status);
CREATE INDEX ix_bookings_created    ON bookings (created_at);
CREATE TRIGGER t_bookings_upd BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE booking_status_history (
  id          BIGSERIAL PRIMARY KEY,
  booking_id  BIGINT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  from_status VARCHAR(30),
  to_status   VARCHAR(30) NOT NULL,
  actor_id    BIGINT REFERENCES users(id),
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_bsh_booking ON booking_status_history (booking_id, created_at);

-- ---------- payments ----------
CREATE TABLE payment_evidence (
  id              BIGSERIAL PRIMARY KEY,
  booking_id      BIGINT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  uploaded_by     BIGINT NOT NULL REFERENCES users(id),
  file_key        TEXT NOT NULL,
  mime_type       VARCHAR(80) NOT NULL,
  upi_reference   VARCHAR(60),
  claimed_amount  NUMERIC(12,2),
  paid_at         TIMESTAMPTZ,
  status          VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  verified_amount NUMERIC(12,2),
  decision_reason TEXT,
  verified_by     BIGINT REFERENCES users(id),
  verified_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_pe_booking ON payment_evidence (booking_id);
CREATE INDEX ix_pe_status  ON payment_evidence (status);
-- the same UPI reference can never be accepted twice
CREATE UNIQUE INDEX ux_pe_verified_ref ON payment_evidence (upper(upi_reference))
  WHERE status = 'verified' AND upi_reference IS NOT NULL;

CREATE TABLE payments (
  id           BIGSERIAL PRIMARY KEY,
  booking_id   BIGINT NOT NULL REFERENCES bookings(id),
  kind         VARCHAR(20) NOT NULL CHECK (kind IN ('advance','balance','other_charge','refund')),
  amount       NUMERIC(12,2) NOT NULL,
  method       VARCHAR(20) NOT NULL DEFAULT 'upi' CHECK (method IN ('upi','phonepe','cash','bank','other')),
  reference    VARCHAR(60),
  evidence_id  BIGINT UNIQUE REFERENCES payment_evidence(id),
  notes        TEXT,
  recorded_by  BIGINT NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_payments_booking ON payments (booking_id);
CREATE INDEX ix_payments_created ON payments (created_at);

CREATE TABLE deposit_ledger (
  id           BIGSERIAL PRIMARY KEY,
  booking_id   BIGINT NOT NULL REFERENCES bookings(id),
  entry_type   VARCHAR(20) NOT NULL CHECK (entry_type IN ('received','refund','deduction')),
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method       VARCHAR(20),
  reason       TEXT NOT NULL,
  recorded_by  BIGINT NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_deposit_booking ON deposit_ledger (booking_id);

-- ---------- tracking / notifications / audit ----------
CREATE TABLE tracking_updates (
  id           BIGSERIAL PRIMARY KEY,
  car_id       BIGINT NOT NULL REFERENCES cars(id),
  booking_id   BIGINT REFERENCES bookings(id),
  status_text  VARCHAR(120) NOT NULL,
  location_text VARCHAR(200),
  latitude     NUMERIC(9,6) CHECK (latitude  BETWEEN -90  AND 90),
  longitude    NUMERIC(9,6) CHECK (longitude BETWEEN -180 AND 180),
  source       VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','gps_device')),
  recorded_by  BIGINT REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_tracking_car ON tracking_updates (car_id, created_at DESC);

CREATE TABLE notifications (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message     TEXT NOT NULL,
  link        VARCHAR(200),
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_notif_user ON notifications (user_id, created_at DESC);

CREATE TABLE audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    BIGINT REFERENCES users(id),
  action      VARCHAR(60) NOT NULL,
  entity      VARCHAR(40) NOT NULL,
  entity_id   BIGINT,
  details     JSONB,
  ip_address  VARCHAR(60),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_entity ON audit_logs (entity, entity_id);
CREATE INDEX ix_audit_created ON audit_logs (created_at DESC);

-- ---------- default settings (admin edits these from the dashboard) ----------
INSERT INTO app_settings (key, value, is_public) VALUES
 ('business_name',        '"Ayyappa Car Rental Services"', TRUE),
 ('contact_phone',        '""', TRUE),
 ('contact_email',        '""', TRUE),
 ('contact_address',      '""', TRUE),
 ('business_hours',       '"Open 24 hours · 7 days a week"', TRUE),
 ('upi_id',               '""', FALSE),
 ('phonepe_number',       '""', FALSE),
 ('payment_qr_key',       'null', FALSE),
 ('advance_mode',         '"global"', TRUE),       -- global | car
 ('default_advance',      '500', TRUE),
 ('hold_minutes',         '120', TRUE),            -- unpaid request is released after this
 ('min_rental_hours',     '4', TRUE),
 ('grace_minutes',        '30', TRUE),
 ('late_fee_per_hour',    '200', TRUE),
 ('free_cancel_hours',    '24', TRUE),
 ('cancellation_policy',  '"Cancel free of charge up to 24 hours before pickup. Later cancellations may forfeit the booking advance. The refundable deposit is always returned in full when not collected or after a damage-free return."', TRUE),
 ('privacy_policy',       '"We collect identity documents only to verify drivers. Documents are stored privately and visible only to authorised staff."', TRUE),
 ('document_retention_days', '365', FALSE);
