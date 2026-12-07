CREATE TABLE IF NOT EXISTS company_settings (
 id integer PRIMARY KEY CHECK(id=1), recipients jsonb NOT NULL DEFAULT '[]', version integer NOT NULL DEFAULT 1
);
INSERT INTO company_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS suppliers (
 id serial PRIMARY KEY, document text NOT NULL UNIQUE, name text NOT NULL
);
CREATE TABLE IF NOT EXISTS incoming_invoices (
 id serial PRIMARY KEY, access_key text NOT NULL UNIQUE CHECK(length(access_key)=44),
 supplier_id integer NOT NULL REFERENCES suppliers(id), document jsonb NOT NULL,
 xml bytea NOT NULL, xml_hash text NOT NULL, mappings jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'Pendente' CHECK(status IN ('Pendente','Entrada dada')),
 created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL,
 confirmed_at timestamptz, confirmed_by text, version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS supplier_product_links (
 supplier_id integer NOT NULL REFERENCES suppliers(id), supplier_code text NOT NULL,
 product_id integer NOT NULL REFERENCES products(id), PRIMARY KEY(supplier_id,supplier_code)
);
ALTER TABLE incoming_invoices ADD COLUMN IF NOT EXISTS payment_plan jsonb;
CREATE TABLE IF NOT EXISTS payables (
 id serial PRIMARY KEY, invoice_id integer NOT NULL REFERENCES incoming_invoices(id),
 position integer NOT NULL, installment text NOT NULL, due date NOT NULL,
 amount_cents bigint NOT NULL CHECK(amount_cents>0), paid_on date,
 paid_by text, notes text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 1,
 UNIQUE(invoice_id,position)
);
CREATE TABLE IF NOT EXISTS metrics (
 id serial PRIMARY KEY, name text NOT NULL, reference text CHECK(reference IN ('poda','colheita')),
 source text NOT NULL DEFAULT '', parcel text NOT NULL DEFAULT '', entries jsonb NOT NULL,
 active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 actor text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE apps DROP CONSTRAINT IF EXISTS apps_data_check;
ALTER TABLE apps ADD CONSTRAINT apps_data_check CHECK(jsonb_array_length(data::jsonb) IN (5,6,7));
ALTER TABLE apps ADD COLUMN IF NOT EXISTS schedule jsonb;
ALTER TABLE apps ADD COLUMN IF NOT EXISTS metric_id integer REFERENCES metrics(id);
ALTER TABLE apps ADD COLUMN IF NOT EXISTS metric_line text;
CREATE UNIQUE INDEX IF NOT EXISTS app_metric_line_unique ON apps(metric_id,metric_line,(data::jsonb->>1),(data::jsonb->>5)) WHERE metric_id IS NOT NULL;
