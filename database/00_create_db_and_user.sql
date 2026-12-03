-- Run once as the postgres superuser (psql -U postgres). Skip if already done.
CREATE USER car_rental WITH PASSWORD 'CHANGE-ME-use-a-strong-password';   -- put the same value in server/.env PGPASSWORD
CREATE DATABASE car_rental_database OWNER car_rental;
\c car_rental_database
CREATE SCHEMA car_rental_database AUTHORIZATION car_rental;
GRANT ALL PRIVILEGES ON DATABASE car_rental_database TO car_rental;
GRANT ALL PRIVILEGES ON SCHEMA car_rental_database TO car_rental;
-- Then: cd server && npm run migrate
