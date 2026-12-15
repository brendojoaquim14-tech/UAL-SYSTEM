CREATE TABLE IF NOT EXISTS fiscal_parties(id serial PRIMARY KEY,document text NOT NULL UNIQUE,name text NOT NULL,customer boolean NOT NULL DEFAULT false,supplier boolean NOT NULL DEFAULT false,data jsonb NOT NULL DEFAULT '{}',version integer NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS fiscal_products(id serial PRIMARY KEY,issuer text NOT NULL,source_code text NOT NULL,name text NOT NULL,unit text NOT NULL,ncm text NOT NULL DEFAULT '',kind text NOT NULL DEFAULT 'produto' CHECK(kind IN ('produto','servico')),stock_product_id integer REFERENCES products(id),data jsonb NOT NULL DEFAULT '{}',version integer NOT NULL DEFAULT 1,UNIQUE(issuer,source_code));
CREATE TABLE IF NOT EXISTS fiscal_documents(id serial PRIMARY KEY,access_key text NOT NULL UNIQUE,direction text NOT NULL CHECK(direction IN ('recebida','emitida')),model text NOT NULL DEFAULT '55',document jsonb NOT NULL,xml bytea,xml_hash text,source text NOT NULL,actor text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),incoming_id integer REFERENCES incoming_invoices(id));
CREATE TABLE IF NOT EXISTS fiscal_drafts(id serial PRIMARY KEY,document jsonb NOT NULL,version integer NOT NULL DEFAULT 1,status text NOT NULL DEFAULT 'Rascunho',actor text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fiscal_certificates(id integer PRIMARY KEY CHECK(id=1),encrypted jsonb NOT NULL,metadata jsonb NOT NULL,actor text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fiscal_sync(id integer PRIMARY KEY CHECK(id=1),nsu text NOT NULL DEFAULT '000000000000000',next_at timestamptz,lease_until timestamptz,lease_token text,last_status text,last_message text);
INSERT INTO fiscal_sync(id) VALUES(1) ON CONFLICT DO NOTHING;
INSERT INTO fiscal_documents(access_key,direction,document,xml,xml_hash,source,actor,incoming_id)
SELECT access_key,'recebida',document||'{"direction":"recebida","model":"55"}'::jsonb,xml,xml_hash,'Cadastro anterior',created_by,id FROM incoming_invoices ON CONFLICT(access_key) DO NOTHING;
INSERT INTO fiscal_parties(document,name,supplier) SELECT document,name,true FROM suppliers ON CONFLICT(document) DO UPDATE SET supplier=true;

CREATE TABLE IF NOT EXISTS fiscal_distributed(nsu text PRIMARY KEY,schema_name text NOT NULL,xml bytea NOT NULL,xml_hash text NOT NULL,access_key text,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fiscal_issuance_settings(id integer PRIMARY KEY CHECK(id=1),series integer NOT NULL DEFAULT 1,next_number integer NOT NULL DEFAULT 1000,version integer NOT NULL DEFAULT 1,actor text,updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO fiscal_issuance_settings(id) VALUES(1) ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS fiscal_distributed_key_idx ON fiscal_distributed(access_key);
CREATE TABLE IF NOT EXISTS fiscal_automation(id integer PRIMARY KEY CHECK(id=1),enabled boolean NOT NULL DEFAULT false,encrypted_password jsonb,configured_by integer REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO fiscal_automation(id) VALUES(1) ON CONFLICT DO NOTHING;
ALTER TABLE fiscal_sync ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
ALTER TABLE fiscal_sync ADD COLUMN IF NOT EXISTS last_success_at timestamptz;
CREATE INDEX IF NOT EXISTS fiscal_documents_direction_date_idx ON fiscal_documents(direction,(document->>'issued'));
CREATE INDEX IF NOT EXISTS fiscal_documents_return_refs_idx ON fiscal_documents USING gin ((document->'referencedKeys')) WHERE document->>'purpose'='4';
INSERT INTO fiscal_products(issuer,source_code,name,unit)
SELECT DISTINCT ON (i.document->>'supplierDocument',item->>'code') i.document->>'supplierDocument',item->>'code',item->>'description',item->>'unit'
FROM incoming_invoices i CROSS JOIN LATERAL jsonb_array_elements(i.document->'items') item
WHERE item->>'code' IS NOT NULL
ORDER BY i.document->>'supplierDocument',item->>'code',i.id DESC
ON CONFLICT(issuer,source_code) DO NOTHING;

ALTER TABLE fiscal_products ADD COLUMN IF NOT EXISTS family_name text NOT NULL DEFAULT '';

ALTER TABLE fiscal_parties ADD COLUMN IF NOT EXISTS default_note_type text;
CREATE OR REPLACE FUNCTION fiscal_effective_note_type(doc jsonb, direction text)
RETURNS text LANGUAGE sql STABLE AS $$
 SELECT COALESCE(NULLIF(doc->>'noteType','Não classificada'),
   CASE WHEN direction='recebida' THEN (SELECT default_note_type FROM fiscal_parties
     WHERE supplier AND document=doc->>'supplierDocument') END, 'Não classificada');
$$;
