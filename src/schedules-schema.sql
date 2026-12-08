CREATE TABLE IF NOT EXISTS schedules (
 id serial PRIMARY KEY,
 work_year integer NOT NULL CHECK(work_year BETWEEN 1900 AND 9998),
 area_id integer NOT NULL REFERENCES areas(id),
 cycle text NOT NULL CHECK(cycle ~ '^\d{4}\.[12]$'),
 metric_id integer REFERENCES metrics(id),
 snapshot jsonb NOT NULL,
 created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(metric_id,area_id,cycle)
);
ALTER TABLE apps ADD COLUMN IF NOT EXISTS schedule_id integer REFERENCES schedules(id);
CREATE INDEX IF NOT EXISTS apps_schedule_id_idx ON apps(schedule_id);
CREATE INDEX IF NOT EXISTS schedules_year_idx ON schedules(work_year,id);
