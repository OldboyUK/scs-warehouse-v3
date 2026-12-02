-- Custom production blocks sit alongside CIP. They stay off blending and appointments,
-- and they may cover more than one production lane.

ALTER TABLE schedule_bookings DROP CONSTRAINT schedule_bookings_block_type_check;

ALTER TABLE schedule_bookings
  ADD CONSTRAINT schedule_bookings_block_type_check
  CHECK (
    block_type = 'booking'
    OR (block_type IN ('cip', 'custom') AND schedule_kind = 'production')
  );

ALTER TABLE schedule_bookings DROP CONSTRAINT schedule_bookings_lane_span_check;

ALTER TABLE schedule_bookings
  ADD CONSTRAINT schedule_bookings_lane_span_check
  CHECK (
    lane_span >= 1
    AND lane_span <= 5
    AND (block_type IN ('cip', 'custom') OR lane_span = 1)
  );
