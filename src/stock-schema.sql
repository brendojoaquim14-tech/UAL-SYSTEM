CREATE TABLE IF NOT EXISTS stock_products (
 product_id integer PRIMARY KEY REFERENCES products(id), unit text NOT NULL,
 counted_at timestamptz, version integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS stock_moves (
 id serial PRIMARY KEY, product_id integer NOT NULL REFERENCES products(id),
 quantity numeric(20,6) NOT NULL, unit text NOT NULL, kind text NOT NULL,
 actor text NOT NULL, at timestamptz NOT NULL DEFAULT now(), notes text NOT NULL DEFAULT '',
 invoice_id integer REFERENCES incoming_invoices(id), invoice_line text, app_id integer REFERENCES apps(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_invoice_item_unique ON stock_moves(invoice_id,invoice_line) WHERE invoice_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS stock_usage (
 app_id integer PRIMARY KEY REFERENCES apps(id), movement_id integer NOT NULL REFERENCES stock_moves(id), active boolean NOT NULL DEFAULT true
);
ALTER TABLE incoming_invoices ADD COLUMN IF NOT EXISTS stock_conversions jsonb NOT NULL DEFAULT '{}';
ALTER TABLE incoming_invoices ADD COLUMN IF NOT EXISTS stock_already_counted boolean NOT NULL DEFAULT false;
ALTER TABLE incoming_invoices ADD COLUMN IF NOT EXISTS stock_reason text NOT NULL DEFAULT '';
ALTER TABLE supplier_product_links ADD COLUMN IF NOT EXISTS stock_unit text;
ALTER TABLE supplier_product_links ADD COLUMN IF NOT EXISTS stock_factor numeric(20,6);
ALTER TABLE supplier_product_links ADD COLUMN IF NOT EXISTS source_unit text;

ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS request_key text;
CREATE UNIQUE INDEX IF NOT EXISTS stock_manual_request_unique ON stock_moves(request_key) WHERE request_key IS NOT NULL;
