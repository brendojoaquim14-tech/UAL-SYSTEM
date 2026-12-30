import https from 'node:https';
import {gunzipSync} from 'node:zlib';
import {createHash,randomUUID} from 'node:crypto';
import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {can,deny} from './access.mjs';
import {money,dateOK,validDocument} from './nfe.mjs';
import {COMPANY} from './fiscal.mjs';
import {openCertificate,readCertificate,openAutomationPassword} from './fiscal-certificate.mjs';

const parser=new XMLParser({ignoreAttributes:false,removeNSPrefix:true,parseTagValue:false,parseAttributeValue:false});
const cancelTypes=new Set(['CANCELAMENTO','CANCELAMENTO_POR_SUBSTITUICAO','CANCELAMENTO_DEFERIDO_ANALISE_FISCAL','CANCELAMENTO_POR_OFICIO']);
const q=db=>(sql,...values)=>db.prepare(sql).bind(...values);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function text(value,label){if(typeof value!=='string'||!value.trim())deny('NFS-e sem '+label+'.',502);return value.trim();}
export function parseNfse(xml,key){
 if(typeof xml!=='string'||Buffer.byteLength(xml)>2000000||/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)deny('XML NFS-e inválido.',502);
 const root=parser.parse(xml),inf=root.NFSe?.infNFSe,dps=inf?.DPS?.infDPS;
 if(!inf||!dps||Array.isArray(inf)||Array.isArray(dps)||dps.tpAmb!=='1')deny('NFS-e nacional de produção esperada.',502);
 const id=text(inf['@_Id'],'chave').replace(/^NFS/,'');
 if(!/^\d{50}$/.test(id)||id!==key)deny('Chave NFS-e divergente.',502);
 const supplierDocument=inf.emit?.CNPJ||inf.emit?.CPF,recipientDocument=dps.toma?.CNPJ||dps.toma?.CPF||'';
 if(!validDocument(supplierDocument)||recipientDocument&&!validDocument(recipientDocument))deny('Documento inválido na NFS-e.',502);
 const direction=recipientDocument===COMPANY?'recebida':supplierDocument===COMPANY?'emitida':null;
 // Archive intermediary/unidentified-party documents without presenting them as purchases.
 if(!direction)return null;
 const issued=text(dps.dhEmi,'emissão').slice(0,10);if(!dateOK(issued))deny('Data NFS-e inválida.',502);
 const service=dps.serv?.cServ||{},gross=money(dps.valores?.vServPrest?.vServ),net=money(inf.valores?.vLiq);
 const description=text(service.xDescServ,'descrição do serviço'),number=text(inf.nNFSe,'número');
 return {key:id,model:'NFSE',noteType:'Serviço',direction,number,series:dps.serie||'',issued,competence:dps.dCompet||'',supplierDocument,supplierName:text(inf.emit?.xNome,'prestador'),recipientDocument,recipientName:dps.toma?.xNome||'',totalCents:net,grossCents:gross,netCents:net,nature:inf.xTribNac||'Prestação de serviço',emitter:inf.emit,recipient:dps.toma||{},reference:{infNFSe:inf},items:[{line:'1',code:service.cTribNac||'SERVICO',description,unit:'serv',quantity:'1',unitPrice:(gross/100).toFixed(2),totalCents:gross,service:true,nbs:service.cNBS||'',taxes:dps.valores?.trib||{}}],installments:[]};
}
export function parseNfseBatch(body,httpStatus=200){
 let r;try{r=JSON.parse(body)}catch{deny('ADN NFS-e retornou resposta inválida (HTTP '+httpStatus+').',502)}
 const status=r.StatusProcessamento;
 if(status==='NENHUM_DOCUMENTO_LOCALIZADO'&&[200,404].includes(httpStatus))return {status,documents:[],message:'Nenhum documento novo disponível no ADN.'};
 if(httpStatus!==200||status!=='DOCUMENTOS_LOCALIZADOS'){
  const codes=(r.Erros||[]).slice(0,5).map(e=>String(e.Codigo||'').replace(/[^A-Za-z0-9_-]/g,'')).filter(Boolean).join(', ');
  deny('ADN NFS-e recusou a consulta (HTTP '+httpStatus+(codes?' · '+codes:'')+'). Confira certificado e autorização do CNPJ.',502);
 }
 if(!Array.isArray(r.LoteDFe)||!r.LoteDFe.length||r.LoteDFe.length>50)deny('Lote NFS-e inválido.',502);
 const documents=r.LoteDFe.map(d=>{
  const nsu=String(d.NSU);if(!/^\d{1,18}$/.test(nsu)||typeof d.NSU==='number'&&!Number.isSafeInteger(d.NSU)||!/^\d{50}$/.test(d.ChaveAcesso||'')||!['NFSE','EVENTO'].includes(d.TipoDocumento))deny('Identificação de documento NFS-e inválida.',502);
  let xml;try{xml=gunzipSync(Buffer.from(d.ArquivoXml,'base64'),{maxOutputLength:2000000}).toString('utf8')}catch{deny('XML NFS-e compactado inválido.',502)}
  if(/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)deny('XML NFS-e inválido.',502);
  return {nsu,key:d.ChaveAcesso,type:d.TipoDocumento,event:d.TipoEvento||'',generated:d.DataHoraGeracao||'',xml};
 });
 return {status,documents,message:'Documentos NFS-e recebidos do ADN.'};
}
function requestAdn(path,pfx,password,pdf=false){
 return new Promise((resolve,reject)=>{
  const fail=()=>Object.assign(new Error('Falha de conexão segura com o ADN NFS-e. Nenhum cursor foi avançado.'),{status:502});
  const req=https.request('https://adn.nfse.gov.br'+path,{method:'GET',pfx,passphrase:password,rejectUnauthorized:true,timeout:45000,headers:{Accept:pdf?'application/pdf':'application/json'}},res=>{
   let size=0;const chunks=[];res.on('error',()=>reject(fail()));res.on('data',b=>{size+=b.length;if(size>16000000)req.destroy();else chunks.push(b)});
   res.on('end',()=>{const body=Buffer.concat(chunks);if(res.statusCode===429){const e=Object.assign(new Error('ADN NFS-e limitou as consultas (HTTP 429). Aguarde o próximo horário permitido.'),{status:429});const seconds=Number(res.headers['retry-after']);e.retrySeconds=Number.isFinite(seconds)&&seconds>0?Math.min(86400,Math.max(3600,seconds)):3600;reject(e);return;}resolve({status:res.statusCode,body});});
  });req.on('error',()=>reject(fail()));req.on('timeout',()=>req.destroy());req.end();
 });
}
export async function fetchNfse(pfx,password,nsu){
 const r=await requestAdn('/contribuintes/DFe/'+encodeURIComponent(nsu)+'?lote=true&cnpjConsulta='+COMPANY,pfx,password);
 return parseNfseBatch(r.body.toString('utf8'),r.status);
}
async function credentials(db){
 const r=await q(db)('SELECT c.encrypted,c.metadata,a.encrypted_password,a.enabled FROM fiscal_certificates c JOIN fiscal_automation a ON a.id=c.id WHERE c.id=1').first();
 if(!r?.enabled||!r.encrypted_password)deny('Habilite o certificado A1 para consulta no cadastro fiscal.');
 const password=openAutomationPassword(r.encrypted_password,r.metadata.fingerprint);let pfx;
 try{pfx=openCertificate(r.encrypted,password.toString('utf8'));readCertificate(pfx,password.toString('utf8'));return {pfx,password};}catch(e){password.fill(0);pfx?.fill(0);throw e;}
}
export async function nfsePdf(db,key){
 if(!/^\d{50}$/.test(key))deny('Chave NFS-e inválida.');const c=await credentials(db);
 try{const r=await requestAdn('/danfse/'+key,c.pfx,c.password.toString('utf8'),true);if(r.status!==200||r.body.subarray(0,5).toString()!=='%PDF-')deny('DANFSe indisponível no ADN (HTTP '+r.status+').',502);return r.body;}finally{c.pfx.fill(0);c.password.fill(0)}
}
export async function nfseStatus(db){return q(db)('SELECT nsu,last_status,last_message,last_attempt_at,last_success_at,next_at,lease_until FROM nfse_sync WHERE id=1').first();}
export async function runNfseSync(db,uid,{fetcher=fetchNfse}={}){
 let token,c;
 try{
  const reserved=await db.reserveNfseSync(uid);if(reserved.waiting)return reserved;token=reserved.token;
  c=await credentials(db);const result=await fetcher(c.pfx,c.password.toString('utf8'),reserved.nsu);
  const saved=await db.commitNfseBatch(result,token,uid);token=null;return saved;
 }catch(e){const message=e.status?e.message:'Falha ao processar NFS-e. Lote não confirmado e cursor preservado.';
  if(token)await q(db)("UPDATE nfse_sync SET lease_token=NULL,lease_until=NULL,last_status='ERRO',last_message=?,next_at=now()+(? * interval '1 second') WHERE id=1 AND lease_token=?",message,e.retrySeconds||3600,token).run();
  console.error(JSON.stringify({event:'nfse-sync-error',message}));return {error:true,message};
 }finally{c?.pfx.fill(0);c?.password.fill(0)}
}
export function nfseStore(transaction){
 async function actor(c,uid,permission='fiscal.write'){const u=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[uid])).rows[0];if(!u?.active||!can(u,permission))deny('Sem permissão para consultar NFS-e.',403);return u;}
 return {
  async reserveNfseSync(uid){return transaction(async c=>{await actor(c,uid);const s=(await c.query('SELECT * FROM nfse_sync WHERE id=1 FOR UPDATE')).rows[0];if(new Date(s.next_at)>new Date()||new Date(s.lease_until)>new Date())return {waiting:true,nextAt:s.next_at,message:s.last_message};const token=randomUUID();await c.query("UPDATE nfse_sync SET lease_token=$1,lease_until=now()+interval '3 minutes',last_attempt_at=now() WHERE id=1",[token]);return {...s,token};});},
  async commitNfseBatch(result,token,uid){return transaction(async c=>{
   const u=await actor(c,uid),s=(await c.query('SELECT * FROM nfse_sync WHERE id=1 FOR UPDATE')).rows[0];if(s.lease_token!==token)deny('A consulta NFS-e perdeu a reserva.',409);
   let nsu=BigInt(s.nsu),complete=0,events=0,duplicates=0;
   for(const d of result.documents){
    if(BigInt(d.nsu)<=nsu)deny('Lote NFS-e fora de ordem. Cursor preservado.',502);nsu=BigInt(d.nsu);
    const bytes=Buffer.from(d.xml),hash=digest(bytes),existing=(await c.query('SELECT xml_hash FROM nfse_distributed WHERE nsu=$1',[d.nsu])).rows[0];if(existing&&existing.xml_hash!==hash)deny('ADN retornou conteúdo diferente para o mesmo NSU.',502);
    await c.query('INSERT INTO nfse_distributed(nsu,access_key,kind,event_type,xml,xml_hash) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(nsu) DO NOTHING',[d.nsu,d.key,d.type,d.event,bytes,hash]);
    if(d.type==='EVENTO'){
     const event={type:d.event,name:d.event,date:d.generated};await c.query("UPDATE fiscal_documents SET document=document||jsonb_build_object('lastEvent',$1::jsonb) WHERE access_key=$2 AND model='NFSE'",[JSON.stringify(event),d.key]);
     if(cancelTypes.has(d.event))await c.query("UPDATE fiscal_documents SET document=document||'{\"cancelled\":true}'::jsonb WHERE access_key=$1 AND model='NFSE'",[d.key]);events++;continue;
    }
    const doc=parseNfse(d.xml,d.key);if(!doc)continue;
    const old=(await c.query('SELECT id,xml_hash FROM fiscal_documents WHERE access_key=$1',[d.key])).rows[0];if(old){if(old.xml_hash!==hash)deny('XML NFS-e divergente. Original preservado.',409);duplicates++;continue;}
    const prior=(await c.query('SELECT event_type FROM nfse_distributed WHERE access_key=$1 AND kind=$2',[d.key,'EVENTO'])).rows;if(prior.some(e=>cancelTypes.has(e.event_type)))doc.cancelled=true;
    await c.query("INSERT INTO fiscal_documents(access_key,direction,model,document,xml,xml_hash,source,actor) VALUES($1,$2,'NFSE',$3,$4,$5,'ADN NFS-e',$6)",[doc.key,doc.direction,JSON.stringify(doc),bytes,hash,u.name]);
    if(doc.direction==='recebida')await c.query('INSERT INTO fiscal_parties(document,name,supplier) VALUES($1,$2,true) ON CONFLICT(document) DO UPDATE SET supplier=true',[doc.supplierDocument,doc.supplierName]);complete++;
   }
   const more=result.documents.length===50,delay=more?60:3600;
   await c.query('UPDATE nfse_sync SET nsu=$1,lease_token=NULL,lease_until=NULL,last_status=$2,last_message=$3,last_success_at=now(),next_at=now()+($4 * interval \'1 second\') WHERE id=1',[String(nsu),result.status,result.message,delay]);
   await c.query('INSERT INTO audit(actor,action,entity,record,current) VALUES($1,$2,$3,1,$4)',[u.name,'Consulta','NFS-e ADN',JSON.stringify({complete,duplicates,events,nsu:String(nsu),status:result.status})]);
   console.info(JSON.stringify({event:'nfse-sync',complete,duplicates,events,nsu:String(nsu),status:result.status}));return {complete,duplicates,events,more,status:result.status,message:result.message};
  });},
  async importServiceInvoice(id,uid){return transaction(async c=>{
   const u=await actor(c,uid,'invoices.write');await actor(c,uid);
   const f=(await c.query("SELECT * FROM fiscal_documents WHERE id=$1 AND model='NFSE' FOR UPDATE",[id])).rows[0];if(!f||f.direction!=='recebida'||f.document.cancelled)deny('Selecione uma NFS-e recebida e não cancelada.');
   const existing=(await c.query('SELECT id FROM incoming_invoices WHERE access_key=$1',[f.access_key])).rows[0];if(existing)return existing;
   const d=f.document,supplier=(await c.query('INSERT INTO suppliers(document,name) VALUES($1,$2) ON CONFLICT(document) DO UPDATE SET document=EXCLUDED.document RETURNING id',[d.supplierDocument,d.supplierName])).rows[0];
   const row=(await c.query("INSERT INTO incoming_invoices(access_key,supplier_id,document,xml,xml_hash,mappings,created_by) VALUES($1,$2,$3,$4,$5,'{}',$6) RETURNING id",[f.access_key,supplier.id,JSON.stringify(d),f.xml,f.xml_hash,u.name])).rows[0];
   await c.query('INSERT INTO audit(actor,action,entity,record,current) VALUES($1,$2,$3,$4,$5)',[u.name,'Importação','Entrada NFS-e',row.id,JSON.stringify({key:f.access_key})]);return row;
  });}
 };
}
