-- ============================================================
-- HEADHUNT COLOURS EXPANSION
-- Add orange (enemy) and purple (target)
-- ============================================================

ALTER TABLE headhunts
  DROP CONSTRAINT IF EXISTS headhunts_colour_check;

ALTER TABLE headhunts
  ADD CONSTRAINT headhunts_colour_check
  CHECK (
    colour IN ('red', 'green', 'blue', 'orange', 'purple', 'black')
  );
