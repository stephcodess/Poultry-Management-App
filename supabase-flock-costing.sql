-- Flock costing: medicine stock and per-flock expenses.
-- Run once in the Supabase SQL editor. Safe to run again.

-- 1. Medicine and vaccine purchases (stock bought)
CREATE TABLE IF NOT EXISTS medicine_purchases (
  id          BIGINT PRIMARY KEY,
  date        TEXT    NOT NULL,
  month_year  TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  record_type TEXT    NOT NULL DEFAULT 'Medication',
  quantity    NUMERIC NOT NULL DEFAULT 1,
  unit        TEXT    NOT NULL DEFAULT 'bottle',
  amount      NUMERIC NOT NULL DEFAULT 0,
  expense_id  BIGINT,
  supplier    TEXT,
  notes       TEXT,
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE medicine_purchases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon read medicine_purchases"   ON medicine_purchases;
DROP POLICY IF EXISTS "anon upsert medicine_purchases" ON medicine_purchases;
DROP POLICY IF EXISTS "anon update medicine_purchases" ON medicine_purchases;
DROP POLICY IF EXISTS "anon delete medicine_purchases" ON medicine_purchases;
CREATE POLICY "anon read medicine_purchases"   ON medicine_purchases FOR SELECT USING (true);
CREATE POLICY "anon upsert medicine_purchases" ON medicine_purchases FOR INSERT WITH CHECK (true);
CREATE POLICY "anon update medicine_purchases" ON medicine_purchases FOR UPDATE USING (true);
CREATE POLICY "anon delete medicine_purchases" ON medicine_purchases FOR DELETE USING (true);

-- 2. Each health record can draw a percentage of a purchase
ALTER TABLE health_records ADD COLUMN IF NOT EXISTS purchase_id  BIGINT REFERENCES medicine_purchases(id) ON DELETE SET NULL;
ALTER TABLE health_records ADD COLUMN IF NOT EXISTS percent_used NUMERIC;

-- 3. An expense can be charged to one flock (empty = shared by all flocks)
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS flock_id BIGINT REFERENCES flocks(id) ON DELETE SET NULL;

-- 4. The staff member a salary, IOU or bonus is paid to (from the farm's staff list)
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS staff_name TEXT;

NOTIFY pgrst, 'reload schema';
