import {prepareFiscalStock} from './fiscal-families.mjs';
import {unitKey} from './stock.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {parseDistributedRecord} from './fiscal-distribution.mjs';
import {can,deny} from './access.mjs';
import {parseFiscal,validateParty,validateFiscalProduct,validateDraft,fiscalReferenceInfo,COMPANY} from './fiscal.mjs';
const conflict=()=>deny('Registro alterado por outra pessoa. Reabra antes de salvar.',409);
export async function migrateFiscalReferences(client){
 const rows=(await client.query("SELECT id,document FROM fiscal_documents WHERE document->'reference' IS NOT NULL AND COALESCE(document->>'referencesVersion','')<>'1'")).rows;
 for(const row of rows)await client.query('UPDATE fiscal_documents SET document=document || $1::jsonb WHERE id=$2',[JSON.stringify(fiscalReferenceInfo(row.document)),row.id]);
}
export function createFiscalStore(transaction){
 const actor=async(c,id,key)=>{const u=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[id])).rows[0];if(!u?.active||!can(u,key))deny('Sem permissão para esta operação.',403);return u;};
 const audit=(c,u,action,entity,id,details)=>c.query('INSERT INTO audit(actor,action,entity,record,current) VALUES($1,$2,$3,$4,$5)',[u.name,action,entity,id,JSON.stringify(details)]);
 return {
 async saveFiscalParty(b,uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.write'),d=validateParty(b);let id;
 if(b.id){const r=await c.query('UPDATE fiscal_parties SET document=$1,name=$2,customer=$3,supplier=$4,data=$5,version=version+1 WHERE id=$6 AND version=$7 RETURNING id',[d.document,d.name,d.customer,d.supplier,JSON.stringify(d.data),b.id,b.version]);if(!r.rows.length)conflict();id=b.id;}
 else id=(await c.query('INSERT INTO fiscal_parties(document,name,customer,supplier,data) VALUES($1,$2,$3,$4,$5) RETURNING id',[d.document,d.name,d.customer,d.supplier,JSON.stringify(d.data)])).rows[0].id;
 if(b.defaultNoteType!==undefined){
  if(!['Não classificada','Produção','Serviço','Abastecimento','Adubo','Outros'].includes(b.defaultNoteType))deny('Tipo de nota inválido.');
  d.defaultNoteType=d.supplier&&b.defaultNoteType!=='Não classificada'?b.defaultNoteType:null;
  await c.query('UPDATE fiscal_parties SET default_note_type=$1 WHERE id=$2',[d.defaultNoteType,id]);
 }
 await audit(c,u,'Cadastro','Clientes/fornecedores fiscais',id,d);return {id};})},
 async saveFiscalProduct(b,uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.write'),d=validateFiscalProduct(b);if(d.stock_product_id&&!can(u,'products.view'))deny('Sem permissão para vincular produtos de estoque.',403);if(d.stock_product_id&&!(await c.query('SELECT id FROM products WHERE id=$1 AND family_id=id',[d.stock_product_id])).rows.length)deny('Escolha o produto principal do estoque.');let id;
 if(b.id){const r=await c.query('UPDATE fiscal_products SET source_code=$1,name=$2,unit=$3,ncm=$4,kind=$5,stock_product_id=$6,version=version+1 WHERE id=$7 AND version=$8 RETURNING id',[d.source_code,d.name,d.unit,d.ncm,d.kind,d.stock_product_id,b.id,b.version]);if(!r.rows.length)conflict();id=b.id;}
 else id=(await c.query('INSERT INTO fiscal_products(issuer,source_code,name,unit,ncm,kind,stock_product_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[COMPANY,d.source_code,d.name,d.unit,d.ncm,d.kind,d.stock_product_id])).rows[0].id;
 const family=String(b.family_name||'').trim();if(family.length>100)deny('Família deve ter até 100 caracteres.');await c.query('UPDATE fiscal_products SET family_name=$1 WHERE id=$2',[family,id]);
 await audit(c,u,'Cadastro','Produtos fiscais',id,{...d,family_name:family});return {id};})},
 async importFiscal(b,uid,source='XML'){return transaction(async c=>{const u=await actor(c,uid,'fiscal.write'),recipients=(await c.query('SELECT recipients FROM company_settings WHERE id=1')).rows[0].recipients,parsed=parseFiscal(b.file,recipients),d=parsed.document;
 const other=d.direction==='emitida'?d.recipient:d.emitter,doc=other.CNPJ||other.CPF;
 await c.query('INSERT INTO fiscal_parties(document,name,customer,supplier,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT(document) DO UPDATE SET customer=fiscal_parties.customer OR EXCLUDED.customer,supplier=fiscal_parties.supplier OR EXCLUDED.supplier',[doc,other.xNome,d.direction==='emitida',d.direction==='recebida',JSON.stringify(other)]);
 for(const i of d.fiscalItems)await c.query('INSERT INTO fiscal_products(issuer,source_code,name,unit,ncm,data) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(issuer,source_code) DO NOTHING',[d.supplierDocument,i.code,i.name,i.unit,i.ncm||'',JSON.stringify({taxes:i.taxes,cfop:i.cfop,lastPrice:i.unitPrice})]);
 const incomingType=(await c.query("SELECT document->>'noteType' AS type FROM incoming_invoices WHERE access_key=$1",[d.key])).rows[0]?.type;
 if(incomingType)d.noteType=incomingType;
 const archived=(await c.query('SELECT nsu,schema_name,xml FROM fiscal_distributed WHERE access_key=$1 ORDER BY nsu',[d.key])).rows;for(const item of archived){const record=parseDistributedRecord({nsu:item.nsu,schema:item.schema_name,xml:Buffer.from(item.xml).toString('utf8')});if(record.event){d.lastEvent=record.event;if(record.event.type==='110111'&&record.event.accepted)d.cancelled=true;}if(record.summary?.sefazStatus==='2')d.cancelled=true;}
 const old=(await c.query('SELECT id,xml_hash FROM fiscal_documents WHERE access_key=$1 FOR UPDATE',[d.key])).rows[0];
 if(old?.xml_hash&&old.xml_hash!==parsed.hash)deny('Já existe XML diferente com essa chave. O original foi preservado.',409);
 if(old){await c.query("UPDATE fiscal_documents SET document=$1::jsonb || jsonb_strip_nulls(jsonb_build_object('noteType',document->'noteType','lastEvent',document->'lastEvent','cancelled',document->'cancelled','sefazStatus',document->'sefazStatus')),xml=$2,xml_hash=$3 WHERE id=$4",[JSON.stringify(d),parsed.bytes,parsed.hash,old.id]);return {id:old.id,duplicate:true};}
 const row=(await c.query('INSERT INTO fiscal_documents(access_key,direction,document,xml,xml_hash,source,actor) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[d.key,d.direction,JSON.stringify(d),parsed.bytes,parsed.hash,source,u.name])).rows[0];await audit(c,u,'Importação','Central fiscal',row.id,{key:d.key,direction:d.direction,hash:parsed.hash});return row;
 })},
 async saveFiscalDraft(b,uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.emit'),d=validateDraft(b);if(!(await c.query('SELECT id FROM fiscal_parties WHERE id=$1 AND customer',[d.customerId])).rows.length)deny('Selecione um cliente.');for(const i of d.items){const p=(await c.query('SELECT * FROM fiscal_products WHERE id=$1',[i.productId])).rows[0];if(!p||p.issuer!==COMPANY||p.kind!=='produto')deny('Escolha produtos próprios para emissão de NF-e.');i.name=p.name;i.unit=p.unit;i.code=p.source_code;i.ncm=p.ncm;}
 if(d.referenceId&&!(await c.query("SELECT id FROM fiscal_documents WHERE id=$1 AND direction='emitida'",[d.referenceId])).rows.length)deny('Modelo de nota inexistente.');let id;
 if(b.id){const r=await c.query("UPDATE fiscal_drafts SET document=$1,version=version+1,actor=$2,updated_at=now() WHERE id=$3 AND version=$4 AND status='Rascunho' RETURNING id",[JSON.stringify(d),u.name,b.id,b.version]);if(!r.rows.length)conflict();id=b.id;}
 else id=(await c.query('INSERT INTO fiscal_drafts(document,actor) VALUES($1,$2) RETURNING id',[JSON.stringify(d),u.name])).rows[0].id;
 await audit(c,u,'Rascunho','Emissão NF-e',id,{totalCents:d.totalCents,items:d.items.length});return {id};})},
 async saveFiscalCertificate(encrypted,metadata,uid,automaticPassword=null){return transaction(async c=>{const u=await actor(c,uid,'fiscal.configure');if(automaticPassword)await actor(c,uid,'fiscal.write');await c.query('INSERT INTO fiscal_certificates(id,encrypted,metadata,actor) VALUES(1,$1,$2,$3) ON CONFLICT(id) DO UPDATE SET encrypted=EXCLUDED.encrypted,metadata=EXCLUDED.metadata,actor=EXCLUDED.actor,updated_at=now()',[JSON.stringify(encrypted),JSON.stringify(metadata),u.name]);await c.query('UPDATE fiscal_automation SET enabled=$1,encrypted_password=$2,configured_by=$3,updated_at=now() WHERE id=1',[!!automaticPassword,automaticPassword?JSON.stringify(automaticPassword):null,uid]);await audit(c,u,'Configuração','Certificado fiscal',1,{...metadata,automatic:!!automaticPassword});return {ok:true,metadata,automatic:!!automaticPassword};})},
 async pauseFiscalAutomation(uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.configure');await c.query('UPDATE fiscal_automation SET enabled=false,encrypted_password=NULL,updated_at=now() WHERE id=1');await audit(c,u,'Configuração','Consulta fiscal automática',1,{enabled:false});return {ok:true};})},
 async linkFiscalEntry(id,incomingId,uid){return transaction(async c=>{
 const user=await actor(c,uid,'fiscal.write');await actor(c,uid,'invoices.write');
 const d=(await c.query('SELECT document FROM fiscal_documents WHERE id=$1',[id])).rows[0];
 const row=(await c.query('SELECT * FROM incoming_invoices WHERE id=$1 FOR UPDATE',[incomingId])).rows[0];
 if(!row||!d||row.access_key!==d.document.key)deny('Entrada incompatível.');
 if(d.document.cancelled||d.document.sefazStatus==='2')deny('Nota cancelada.');
 await c.query('UPDATE fiscal_documents SET incoming_id=$1 WHERE id=$2',[incomingId,id]);if(row.status!=='Pendente'||row.document.model==='NFSE')return;
 const links=(await c.query('SELECT * FROM fiscal_products WHERE issuer=$1 ORDER BY id FOR UPDATE',[d.document.supplierDocument])).rows;
 const mappings={...row.mappings},conversions={...row.stock_conversions};let changed=false;
 for(const item of row.document.items){
  const p=links.find(p=>p.source_code===item.code);if(!p||p.kind!=='produto')continue;
  // Preserve translations already chosen in Entrada. Never create inventory on XML capture.
  if(!mappings[item.line]){
   let target=p.stock_product_id;
   if(!target&&can(user,'products.write')&&can(user,'stock.write')){
    target=await prepareFiscalStock(c,p,user);p.stock_product_id=target;
   }
   if(target){mappings[item.line]=target;changed=true;}
  }
  if(mappings[item.line]&&!conversions[item.line]){
   const settings=(await c.query('SELECT unit FROM stock_products WHERE product_id=$1',[mappings[item.line]])).rows[0];
   if(settings&&unitKey(settings.unit)===unitKey(item.unit)){conversions[item.line]={unit:settings.unit,factor:1};changed=true;}
  }
 }
 if(changed)await c.query('UPDATE incoming_invoices SET mappings=$1,stock_conversions=$2,version=version+1 WHERE id=$3',[JSON.stringify(mappings),JSON.stringify(conversions),incomingId]);
 })},
 async archiveFiscalDistribution(d,uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.write'),record=parseDistributedRecord(d),bytes=Buffer.from(d.xml),hash=createHash('sha256').update(bytes).digest('hex');const old=(await c.query('SELECT xml_hash FROM fiscal_distributed WHERE nsu=$1',[d.nsu])).rows[0];if(old&&old.xml_hash!==hash)deny('A SEFAZ retornou conteúdo diferente para o mesmo NSU.',502);await c.query('INSERT INTO fiscal_distributed(nsu,schema_name,xml,xml_hash,access_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT(nsu) DO NOTHING',[d.nsu,d.schema,bytes,hash,record.key||null]);
 if(record.summary){await c.query("INSERT INTO fiscal_documents(access_key,direction,document,source,actor) VALUES($1,'recebida',$2,'SEFAZ',$3) ON CONFLICT(access_key) DO UPDATE SET document=fiscal_documents.document || jsonb_build_object('sefazStatus',EXCLUDED.document->'sefazStatus')",[record.key,JSON.stringify(record.summary),u.name]);}
 if(record.event)await c.query("UPDATE fiscal_documents SET document=document || jsonb_build_object('lastEvent',$1::jsonb) WHERE access_key=$2 AND (document->'lastEvent'->>'date' IS NULL OR document->'lastEvent'->>'date'<=$3)",[JSON.stringify(record.event),record.key,record.event.date]);
 if(record.event?.type==='110111'&&record.event.accepted)await c.query("UPDATE fiscal_documents SET document=document || '{\"cancelled\":true}'::jsonb WHERE access_key=$1",[record.key]);
 return {summary:!!record.summary,event:!!record.event};})},
 async saveFiscalNoteType(b,uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.write');if(!['Não classificada','Produção','Serviço','Abastecimento','Adubo','Outros'].includes(b.noteType))deny('Tipo inválido.');const r=await c.query("UPDATE fiscal_documents SET document=jsonb_set(document,'{noteType}',$1::jsonb) WHERE id=$2 RETURNING id",[JSON.stringify(b.noteType),b.id]);if(!r.rows.length)deny('Nota não encontrada.',404);await audit(c,u,'Classificação','Recebimento de notas',b.id,{noteType:b.noteType});return {ok:true};})},
 async saveFiscalNumbering(b,uid){return transaction(async c=>{const u=await actor(c,uid,'fiscal.configure');if(!Number.isSafeInteger(b.series)||b.series<1||b.series>999||!Number.isSafeInteger(b.nextNumber)||b.nextNumber<1||b.nextNumber>999999999)deny('Confira série e próximo número.');const r=await c.query('UPDATE fiscal_issuance_settings SET series=$1,next_number=$2,version=version+1,actor=$3,updated_at=now() WHERE id=1 AND version=$4 RETURNING series,next_number,version',[b.series,b.nextNumber,u.name,b.version]);if(!r.rows.length)conflict();await audit(c,u,'Configuração','Numeração NF-e',1,{series:b.series,nextNumber:b.nextNumber});return r.rows[0];})},
 async reserveFiscalSync(uid){return transaction(async c=>{await actor(c,uid,'fiscal.write');const s=(await c.query('SELECT * FROM fiscal_sync WHERE id=1 FOR UPDATE')).rows[0];if(s.next_at&&new Date(s.next_at)>new Date())deny('Aguarde até '+new Date(s.next_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' para consultar novamente.',429);if(s.lease_until&&new Date(s.lease_until)>new Date())deny('Já existe uma consulta em andamento.',409);const token=randomUUID();await c.query("UPDATE fiscal_sync SET lease_until=now()+interval '10 minutes',lease_token=$1 WHERE id=1",[token]);return {...s,token};})}
 };
}

