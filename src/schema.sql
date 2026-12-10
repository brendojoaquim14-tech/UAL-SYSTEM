CREATE TABLE IF NOT EXISTS migrations (id integer PRIMARY KEY);
CREATE TABLE IF NOT EXISTS users (
 id serial PRIMARY KEY,
 name text NOT NULL,
 role text NOT NULL CHECK(role IN ('Administrador','Operador','Consulta')),
 salt text NOT NULL,
 hash text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_name_unique ON users(lower(name));
CREATE TABLE IF NOT EXISTS sessions (
 token text PRIMARY KEY,
 uid integer NOT NULL REFERENCES users(id),
 expires bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS audit (
 id serial PRIMARY KEY,
 at timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
 actor text, action text, entity text, record integer,
 previous text, current text
);
CREATE TABLE IF NOT EXISTS products (
 id integer PRIMARY KEY CHECK(id BETWEEN 1 AND 1000),
 data text NOT NULL CHECK(jsonb_array_length(data::jsonb)=19),
 actor text, version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS areas (
 id integer PRIMARY KEY,
 data text NOT NULL CHECK(jsonb_array_length(data::jsonb)=5),
 actor text, version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS area_key
 ON areas(lower(trim(data::jsonb->>0)),lower(trim(data::jsonb->>1)));
CREATE TABLE IF NOT EXISTS apps (
 id integer PRIMARY KEY,
 data text NOT NULL CHECK(jsonb_array_length(data::jsonb)=5),
 actor text, version integer NOT NULL DEFAULT 1
);
CREATE OR REPLACE FUNCTION audit_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO audit(actor,action,entity,record,previous,current)
 VALUES(NEW.actor,CASE WHEN TG_OP='INSERT' THEN 'Inclusão' ELSE 'Alteração' END,
 TG_ARGV[0],NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.data ELSE NULL END,NEW.data);
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS audit_products ON products;
CREATE TRIGGER audit_products AFTER INSERT OR UPDATE ON products
 FOR EACH ROW EXECUTE FUNCTION audit_record('Produtos');
DROP TRIGGER IF EXISTS audit_areas ON areas;
CREATE TRIGGER audit_areas AFTER INSERT OR UPDATE ON areas
 FOR EACH ROW EXECUTE FUNCTION audit_record('Áreas');
DROP TRIGGER IF EXISTS audit_apps ON apps;
CREATE TRIGGER audit_apps AFTER INSERT OR UPDATE ON apps
 FOR EACH ROW EXECUTE FUNCTION audit_record('Aplicações');

-- A separate record per area/cycle preserves all previous seasons.
CREATE TABLE IF NOT EXISTS prunings (
 id integer PRIMARY KEY,
 data text NOT NULL CHECK(jsonb_array_length(data::jsonb)=3)
   CHECK((data::jsonb->>1) ~ '^[0-9]{4}\.[12]$'),
 actor text, version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS pruning_area_cycle
 ON prunings ((data::jsonb->>0),(data::jsonb->>1));
DROP TRIGGER IF EXISTS audit_prunings ON prunings;
CREATE TRIGGER audit_prunings AFTER INSERT OR UPDATE ON prunings
 FOR EACH ROW EXECUTE FUNCTION audit_record('Podas');
ALTER TABLE apps DROP CONSTRAINT IF EXISTS apps_data_check;
ALTER TABLE apps ADD CONSTRAINT apps_data_check CHECK(jsonb_array_length(data::jsonb) IN (5,6,7));

CREATE TABLE IF NOT EXISTS profiles (
 id serial PRIMARY KEY,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
 active boolean NOT NULL DEFAULT true,
 permissions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(permissions)='array'),
 system_admin boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_name_unique ON profiles(lower(trim(name)));
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_id integer REFERENCES profiles(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;



-- Per-account appearance and interface language; independent of access profiles.
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{"language":"pt-BR","theme":"light","sidebarStyle":"classic"}'::jsonb
 CHECK(jsonb_typeof(preferences)='object' AND preferences->>'language' IN ('pt-BR','en','es','it') AND preferences->>'theme' IN ('light','dark'));

