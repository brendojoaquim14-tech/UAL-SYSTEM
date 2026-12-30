CREATE TABLE IF NOT EXISTS nfse_sync(id integer PRIMARY KEY CHECK(id=1),nsu text NOT NULL DEFAULT '0',next_at timestamptz,lease_until timestamptz,lease_token text,last_status text,last_message text,last_attempt_at timestamptz,last_success_at timestamptz);
INSERT INTO nfse_sync(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS nfse_distributed(nsu text PRIMARY KEY,access_key text NOT NULL,kind text NOT NULL,event_type text,xml bytea NOT NULL,xml_hash text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS nfse_distributed_key_idx ON nfse_distributed(access_key);
ALTER TABLE incoming_invoices DROP CONSTRAINT IF EXISTS incoming_invoices_access_key_check;
ALTER TABLE incoming_invoices ADD CONSTRAINT incoming_invoices_access_key_check CHECK (
 (COALESCE(document->>'model','55')='NFSE' AND access_key ~ '^[0-9]{50}$') OR
 (COALESCE(document->>'model','55')<>'NFSE' AND access_key ~ '^[0-9]{44}$')
);
