-- 004 · Contact details for the floating Chat button (WhatsApp / Call / Gmail).
-- Change them any time in Admin → Settings.
SET search_path TO car_rental_database;

INSERT INTO app_settings (key, value, is_public) VALUES ('whatsapp_number', '"8500580680"', TRUE)
ON CONFLICT (key) DO NOTHING;

UPDATE app_settings SET value = '"8500580680"' WHERE key = 'contact_phone' AND value = '""';
UPDATE app_settings SET value = '"test@gmail.com"' WHERE key = 'contact_email' AND value = '""';
