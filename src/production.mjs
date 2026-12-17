import {can, deny} from './access.mjs';
import {excelWeek} from './field-calculations.mjs';

const roles = ['campo', 'lider', 'colaborador'];
const seedMigration = 20261217;

export async function initializeProduction(client, seed) {
 await client.query(`
  CREATE TABLE IF NOT EXISTS production_crew (
   id serial PRIMARY KEY, data text NOT NULL, actor text NOT NULL, version integer NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX IF NOT EXISTS production_crew_identity
   ON production_crew ((data::jsonb->>'role'),lower(trim(data::jsonb->>'name')));
  CREATE TABLE IF NOT EXISTS production_entries (
   id serial PRIMARY KEY, request_key uuid NOT NULL UNIQUE, data text NOT NULL,
   actor text NOT NULL, version integer NOT NULL DEFAULT 1
  );
  DROP TRIGGER IF EXISTS audit_production_crew ON production_crew;
  CREATE TRIGGER audit_production_crew AFTER INSERT OR UPDATE ON production_crew
   FOR EACH ROW EXECUTE FUNCTION audit_record('Equipe de produção');
  DROP TRIGGER IF EXISTS audit_production_entries ON production_entries;
  CREATE TRIGGER audit_production_entries AFTER INSERT OR UPDATE ON production_entries
   FOR EACH ROW EXECUTE FUNCTION audit_record('Apontamento de produção');
 `);
 if (!seed || (await client.query('SELECT 1 FROM migrations WHERE id=$1',[seedMigration])).rowCount) return;
 const people = JSON.parse(seed);
 for (const role of roles) {
  if (!Array.isArray(people[role])) throw new Error('Cadastro inicial da equipe inválido.');
  for (const name of people[role]) {
   const data = crewData({role, name});
   await client.query('INSERT INTO production_crew(data,actor) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [JSON.stringify(data),'Cadastro inicial UAL']);
  }
 }
 await client.query('INSERT INTO migrations(id) VALUES($1)',[seedMigration]);
 const counts = await client.query("SELECT data::jsonb->>'role' AS role, count(*)::int AS count FROM production_crew GROUP BY 1");
 console.info('Equipe de produção cadastrada', Object.fromEntries(counts.rows.map(r=>[r.role,r.count])));
}

function crewData({role,name}) {
 if (!roles.includes(role) || typeof name !== 'string' || !name.trim() || name.trim().length > 120) deny('Revise a função e o nome.');
 return {role, name:name.trim()};
}

function decimal(value, label, places) {
 const raw=String(value ?? '').trim() || '0';
 if (!new RegExp('^\\d{1,8}(?:\\.\\d{1,'+places+'})?$').test(raw)) deny('Revise o campo '+label+'.');
 return raw;
}
function textDate(value) {
 if (typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||
     new Date(value).toISOString().slice(0,10)!==value) deny('Informe uma data válida.');
 return value;
}
function parseRow(row) {return {...JSON.parse(row.data), id:row.id, version:row.version};}
function identifier(value) {
 if (!Number.isSafeInteger(Number(value)) || Number(value)<1) deny('Seleção inválida.');
 return Number(value);
}

export function productionStore(transaction) {
 return {
  saveProductionCrew(body,actor) {
   return transaction(async client=>{
    const data=crewData(body);
    if (!body.id) return (await client.query('INSERT INTO production_crew(data,actor) VALUES($1,$2) RETURNING id',
      [JSON.stringify(data),actor])).rows[0];
    const res=await client.query("UPDATE production_crew SET data=$1,actor=$2,version=version+1 WHERE id=$3 AND version=$4 AND data::jsonb->>'role'=$5 RETURNING id",
     [JSON.stringify(data),actor,identifier(body.id),body.version,data.role]);
    if (!res.rowCount) deny('A função é fixa. Reabra o cadastro para editar o nome atual.',409);
    return res.rows[0];
   });
  },
  saveProductionEntry(body,actor) {
   return transaction(async client=>{
    const date=textDate(body.date);
    const activity=String(body.activity??'').trim();
    if (!activity||activity.length>120) deny('Informe a atividade (até 120 caracteres).');
    if (!Array.isArray(body.areaIds)||!body.areaIds.length||body.areaIds.length>100) deny('Escolha a área e ao menos uma válvula.');
    const ids=[...new Set(body.areaIds.map(identifier))];
    const selected=await client.query('SELECT id,data FROM areas WHERE id=ANY($1::integer[]) ORDER BY id FOR SHARE',[ids]);
    const areas=selected.rows.map(r=>({id:r.id,data:JSON.parse(r.data)}));
    if (areas.length!==ids.length||new Set(areas.map(a=>String(a.data[0]))).size!==1) deny('Selecione somente válvulas da mesma área.');
    const people={};
    for (const role of roles) {
     if (!body[role]) {people[role]=null;continue;}
     const result=await client.query("SELECT id,data FROM production_crew WHERE id=$1 AND data::jsonb->>'role'=$2 FOR SHARE",[identifier(body[role]),role]);
     if (!result.rowCount) deny('Escolha um integrante da função correspondente.');
     people[role]={id:result.rows[0].id,name:JSON.parse(result.rows[0].data).name};
    }
    const average=decimal(body.average,'Média de ruas',6), streets=decimal(body.streets,'Quantidade de ruas',6);
    const units=decimal(body.units,'Total de plantas/cachos',6), price=decimal(body.price,'Valor unitário',6);
    const other=decimal(body.other,'Outros',2), freight=decimal(body.freight,'Frete',2);
    if (!people.colaborador && (Number(units)>0||Number(streets)>0||!(Number(other)>0||Number(freight)>0))) deny('Selecione o colaborador responsável pela produção.');
    const calc=await client.query('SELECT round($1::numeric*$2::numeric+$3::numeric+$4::numeric,2)::text AS total',
     [units,price,other,freight]);
    const data={date,week:Number(excelWeek(date).split('/')[0]),areaIds:areas.map(a=>a.id),area:String(areas[0].data[0]),
     valves:areas.map(a=>a.data[1]).join(', '),variety:[...new Set(areas.map(a=>a.data[3]))].join(', '),
     average,streets,activity,price,...people,units,other,freight,total:calc.rows[0].total};
    if (!body.id) {
     if (typeof body.requestKey!=='string'||! /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.requestKey)) deny('Identificador do lançamento inválido.');
     const result=await client.query('INSERT INTO production_entries(data,actor,request_key) VALUES($1,$2,$3) ON CONFLICT(request_key) DO NOTHING RETURNING id',
      [JSON.stringify(data),actor,body.requestKey]);
     if (result.rowCount) return result.rows[0];
     const previous=await client.query('SELECT id FROM production_entries WHERE request_key=$1 AND actor=$2 AND data=$3',[body.requestKey,actor,JSON.stringify(data)]);
     if (!previous.rowCount) deny('O identificador já foi usado em outro lançamento.',409);
     return previous.rows[0];
    }
    const result=await client.query('UPDATE production_entries SET data=$1,actor=$2,version=version+1 WHERE id=$3 AND version=$4 RETURNING id',
     [JSON.stringify(data),actor,identifier(body.id),body.version]);
    if (!result.rowCount) deny('O apontamento foi alterado. Reabra para editar a versão atual.',409);
    return result.rows[0];
   });
  }
 };
}

export async function productionApi({action,db,me,b,post,out,q}) {
 if (!['crew','production'].includes(action)) return null;
 if (!can(me, action+(post?'.write':'.view'))) deny('Seu perfil não permite esta operação.',403);
 if (post) return out(action==='crew'?await db.saveProductionCrew(b,me.name):await db.saveProductionEntry(b,me.name));
 const crew=(await q("SELECT id,data,version FROM production_crew ORDER BY lower(data::jsonb->>'name'),id").all()).results.map(parseRow);
 if (action==='crew') return out(crew);
 const entries=(await q("SELECT id,data,version FROM production_entries ORDER BY data::jsonb->>'date' DESC,id DESC").all()).results.map(parseRow);
 const areas=(await q('SELECT id,data FROM areas ORDER BY id').all()).results.map(r=>{
  const [area,valve,,variety]=JSON.parse(r.data);return {id:r.id,area:String(area),valve,variety};
 });
 return out({crew,areas,entries});
}
