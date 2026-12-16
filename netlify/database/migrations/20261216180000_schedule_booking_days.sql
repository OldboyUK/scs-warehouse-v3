-- Daily working periods for one production run.
-- Existing bookings have no rows here and keep their current start, end, and end date.

CREATE TABLE schedule_booking_days (
  id text PRIMARY KEY,
  booking_id text NOT NULL REFERENCES schedule_bookings (id) ON DELETE CASCADE,
  period_date date NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  UNIQUE (booking_id, period_date)
);

CREATE INDEX schedule_booking_days_booking_idx ON schedule_booking_days (booking_id);
CREATE INDEX schedule_booking_days_date_idx ON schedule_booking_days (period_date);
