ALTER TABLE products ADD COLUMN IF NOT EXISTS family_id integer REFERENCES products(id);
ALTER TABLE products ADD COLUMN IF NOT EXISTS dose_number integer CHECK(dose_number>0);
CREATE UNIQUE INDEX IF NOT EXISTS product_dose_unique ON products(family_id,dose_number);
CREATE INDEX IF NOT EXISTS products_family ON products(family_id);
CREATE INDEX IF NOT EXISTS stock_moves_product ON stock_moves(product_id);
CREATE INDEX IF NOT EXISTS apps_date ON apps((data::jsonb->>0));
CREATE OR REPLACE FUNCTION ual_stock_unit(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE lower(trim(value)) WHEN 'l' THEN 'L' WHEN 'lt' THEN 'L' WHEN 'litro' THEN 'L' WHEN 'litros' THEN 'L' WHEN 'ml' THEN 'ml' WHEN 'g' THEN 'g' WHEN 'gr' THEN 'g' WHEN 'kg' THEN 'kg' WHEN 'quilo' THEN 'kg' WHEN 'quilos' THEN 'kg' WHEN 'un' THEN 'un' WHEN 'und' THEN 'un' WHEN 'unid' THEN 'un' WHEN 'unidade' THEN 'un' WHEN 'unidades' THEN 'un' ELSE trim(value) END;
$$;
CREATE OR REPLACE FUNCTION ual_stock_convert(q numeric, source text, target text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN ual_stock_unit(source)=ual_stock_unit(target) THEN q
 WHEN (ual_stock_unit(source),ual_stock_unit(target)) IN (('ml','L'),('g','kg')) THEN q/1000
 WHEN (ual_stock_unit(source),ual_stock_unit(target)) IN (('L','ml'),('kg','g')) THEN q*1000 ELSE NULL END;
$$;


ALTER TABLE products ADD COLUMN IF NOT EXISTS family_number integer CHECK(family_number>0);
CREATE UNIQUE INDEX IF NOT EXISTS product_family_number_unique ON products(family_number) WHERE family_id=id;
