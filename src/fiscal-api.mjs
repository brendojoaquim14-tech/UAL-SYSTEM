import {can,deny} from './access.mjs';
import {readCertificate,sealCertificate,openCertificate} from './fiscal-certificate.mjs';
import {fetchDistribution} from './fiscal-distribution.mjs';
export async function fiscalApi({action,req,db,me,b,post,out,q}){
 if(!action.startsWith('fiscal-'))return null;
 const permission=['fiscal-certificate','fiscal-numbering'].includes(action)?'fiscal.configure':action==='fiscal-drafts'&&post?'fiscal.emit':post?'fiscal.write':'fiscal.view';if(!can(me,permission))deny('Seu perfil não permite esta operação.',403);
 const p=new URL(req.url).searchParams;
 if(action==='fiscal-numbering')return post?out(await db.saveFiscalNumbering(b,me.id)):out(await q('SELECT series,next_number,version FROM fiscal_issuance_settings WHERE id=1').first());
 if(action==='fiscal-parties')return post?out(await db.saveFiscalParty(b,me.id)):out((await q('SELECT * FROM fiscal_parties ORDER BY name').all()).results);
 if(action==='fiscal-products')return post?out(await db.saveFiscalProduct(b,me.id)):out((await q('SELECT * FROM fiscal_products ORDER BY name,id').all()).results);
 if(action==='fiscal-stock-options'&&!post){if(!can(me,'products.view'))return out([]);return out((await q('SELECT id,data FROM products WHERE family_id=id ORDER BY id').all()).results.map(r=>({id:r.id,name:JSON.parse(r.data)[0]})));}
 if(action==='fiscal-import'&&post)return out(await db.importFiscal(b,me.id));
 if(action==='fiscal-drafts')return post?out(await db.saveFiscalDraft(b,me.id)):out((await q('SELECT * FROM fiscal_drafts ORDER BY updated_at DESC').all()).results);
 if(action==='fiscal-list'&&!post){
  const direction=['recebida','emitida'].includes(p.get('direction'))?p.get('direction'):'recebida',term=(p.get('q')||'').slice(0,150),from=p.get('from')||'0001-01-01',to=p.get('to')||'9999-12-31';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))deny('Período inválido.');
  const pattern='%'+term.replace(/[\\%_]/g,'\\$&')+'%',page=Math.max(0,Math.min(100000,Math.floor(Number(p.get('page'))||0)));
  const where=" WHERE direction=? AND COALESCE(document->>'issued','')>=? AND COALESCE(document->>'issued','')<=? AND (access_key ILIKE ? OR document::text ILIKE ?)";
  const totals=await q("SELECT count(*)::integer AS total,COALESCE(sum((document->>'totalCents')::bigint),0)::text AS cents FROM fiscal_documents"+where,direction,from,to,pattern,pattern).first();
  const rows=(await q('SELECT id,access_key,direction,document,source,incoming_id,xml IS NOT NULL AS complete FROM fiscal_documents'+where+' ORDER BY document->>\'issued\' DESC,id DESC LIMIT 100 OFFSET ?',direction,from,to,pattern,pattern,page*100).all()).results;
  return out({...totals,rows,page,sync:await q('SELECT nsu,next_at,lease_until,last_status,last_message FROM fiscal_sync WHERE id=1').first()});
 }
 if(action==='fiscal-xml'&&!post){const d=await q('SELECT access_key,xml FROM fiscal_documents WHERE id=?',Number(p.get('id'))).first();if(!d?.xml)deny('XML completo ainda não disponível.',404);return new Response(new Uint8Array(d.xml),{headers:{'Content-Type':'application/xml','Content-Disposition':'attachment; filename="'+d.access_key+'.xml"','Cache-Control':'no-store'}});}
 if(action==='fiscal-document'&&!post){const d=await q('SELECT id,direction,document,incoming_id,xml IS NOT NULL AS complete FROM fiscal_documents WHERE id=?',Number(p.get('id'))).first();if(!d)deny('Nota não encontrada.',404);return out(d);}
 if(action==='fiscal-entry'&&post){
  if(!can(me,'invoices.write'))deny('Sem permissão para notas de entrada.',403);
  const d=await q('SELECT * FROM fiscal_documents WHERE id=?',b.id).first();if(!d||d.direction!=='recebida'||!d.xml)deny('Selecione uma nota recebida com XML completo.');
  if(d.document.cancelled||d.document.sefazStatus==='2')deny('Nota cancelada: revise o estoque já registrado antes de qualquer nova entrada.');
  let incoming=await q('SELECT id FROM incoming_invoices WHERE access_key=?',d.access_key).first();
  if(!incoming){try{incoming=await db.importInvoice({file:Buffer.from(d.xml).toString('base64')},me.id)}catch(e){if(e.status!==409&&e.code!=='23505')throw e;incoming=await q('SELECT id FROM incoming_invoices WHERE access_key=?',d.access_key).first();if(!incoming)throw e;}}
  await db.linkFiscalEntry(d.id,incoming.id,me.id);
  return out({id:incoming.id});
 }
 if(action==='fiscal-certificate'){
  if(!post)return out(await q('SELECT metadata,updated_at FROM fiscal_certificates WHERE id=1').first());
  if(typeof b.file!=='string'||b.file.length>1400000)deny('Selecione o arquivo A1.');const pfx=Buffer.from(b.file,'base64');
  try{const {metadata}=readCertificate(pfx,b.password);return out(await db.saveFiscalCertificate(sealCertificate(pfx,b.password),metadata,me.id));}finally{pfx.fill(0)}
 }
 if(action==='fiscal-sync'&&post){
  const certificate=await q('SELECT encrypted FROM fiscal_certificates WHERE id=1').first();if(!certificate)deny('Cadastre primeiro o certificado A1 nas configurações fiscais.');
  const pfx=openCertificate(certificate.encrypted,b.password);let reserved=null;
  try{
   readCertificate(pfx,b.password);const sync=await db.reserveFiscalSync(me.id);reserved=sync.token;
   const result=await fetchDistribution(pfx,b.password,sync.nsu);let complete=0,summaries=0,events=0;
   if(['137','138'].includes(result.status))for(const d of result.documents){
    if(d.schema.startsWith('procNFe')){await db.importFiscal({file:Buffer.from(d.xml).toString('base64')},me.id,'SEFAZ');complete++;}
    const archived=await db.archiveFiscalDistribution(d,me.id);if(archived.summary)summaries++;if(archived.event)events++;
   }
   const cooldown=result.status!=='138'||result.nsu===result.maxNsu,nsu=['137','138'].includes(result.status)&&result.nsu>=sync.nsu?result.nsu:sync.nsu;
   const saved=await q("UPDATE fiscal_sync SET nsu=?,lease_until=NULL,lease_token=NULL,next_at=CASE WHEN ? THEN now()+interval '1 hour' ELSE NULL END,last_status=?,last_message=? WHERE id=1 AND lease_token=? RETURNING id",nsu,cooldown,result.status,result.message,sync.token).first();if(!saved)deny('A consulta perdeu a reserva; consulte a situação antes de tentar novamente.',409);reserved=null;return out({complete,summaries,events,status:result.status,message:result.message,more:!cooldown});
  }finally{pfx.fill(0);if(reserved)await q("UPDATE fiscal_sync SET lease_until=NULL,lease_token=NULL,next_at=now()+interval '1 hour',last_status='erro',last_message='Consulta interrompida; cursor preservado.' WHERE id=1 AND lease_token=?",reserved).run();}
 }
 deny('Operação fiscal não disponível.',405);
}
