import {runNfseSync,nfseStatus,nfsePdf} from './nfse.mjs';
import {pdfZip} from './note-zip.mjs';
import {notePdf,fiscalPdfName} from './note-pdf.mjs';
import {productFamily} from './fiscal-families.mjs';
import {stockQuery} from './stock-api.mjs';
import {catalogWorkbook} from './fiscal-catalog.mjs';
import {can,deny} from './access.mjs';
import {readCertificate,sealCertificate,openCertificate,sealAutomationPassword,fiscalVaultReady} from './fiscal-certificate.mjs';
import {automaticFiscalStatus,runManualFiscalSync} from './fiscal-sync.mjs';
import {fiscalWorkbook} from './fiscal-export.mjs';
export async function fiscalApi({action,req,db,me,b,post,out,q}){
 if(!action.startsWith('fiscal-'))return null;
 const permission=['fiscal-certificate','fiscal-numbering','fiscal-automation'].includes(action)?'fiscal.configure':action==='fiscal-drafts'?'fiscal.emit':post?'fiscal.write':'fiscal.view';if(!can(me,permission))deny('Seu perfil não permite esta operação.',403);
 const p=new URL(req.url).searchParams;
 const catalogProducts=async()=>{
  const rows=(await q('SELECT * FROM fiscal_products ORDER BY id').all()).results;
  const stocks=can(me,'stock.view')?(await q(stockQuery).all()).results:[];
  return rows.map(r=>{const stock=stocks.find(p=>p.id===r.stock_product_id);return {...r,family:productFamily(r),stock_balance:stock&&!stock.unit_conflicts?stock.balance:null,stock_unit:stock?.unit||'',stock_counted:!!stock?.counted_at}});
 };

 if(action==='fiscal-catalog-export'&&!post){const type=p.get('type')==='products'?'products':'parties',rows=type==='products'?await catalogProducts():(await q('SELECT * FROM fiscal_parties ORDER BY id').all()).results,file=await catalogWorkbook(rows,{type,q:(p.get('q')||'').slice(0,150),sort:p.get('sort'),family:p.get('family')||''});return new Response(new Uint8Array(file),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="UAL-Cadastro-'+type+'.xlsx"','Cache-Control':'no-store'}});}
 if(action==='fiscal-note-type'&&post)return out(await db.saveFiscalNoteType(b,me.id));
 if(action==='fiscal-pdf'&&!post){const r=await q('SELECT document,access_key,xml,xml IS NOT NULL AS complete FROM fiscal_documents WHERE id=?',Number(p.get('id'))).first();if(!r)deny('Nota não encontrada.',404);return new Response(r.document.model==='NFSE'?await nfsePdf(db,r.access_key):await notePdf(r),{headers:{'Content-Type':'application/pdf','Content-Disposition':'inline; filename="'+fiscalPdfName(r)+'"','Cache-Control':'no-store'}});}
 if(action==='fiscal-numbering')return post?out(await db.saveFiscalNumbering(b,me.id)):out(await q('SELECT series,next_number,version FROM fiscal_issuance_settings WHERE id=1').first());
 if(action==='fiscal-parties')return post?out(await db.saveFiscalParty(b,me.id)):out((await q('SELECT * FROM fiscal_parties ORDER BY name').all()).results);
 if(action==='fiscal-products')return post?out(await db.saveFiscalProduct(b,me.id)):out(await catalogProducts());
 if(action==='fiscal-stock-options'&&!post){if(!can(me,'products.view'))return out([]);return out((await q('SELECT id,data FROM products WHERE family_id=id ORDER BY id').all()).results.map(r=>({id:r.id,name:JSON.parse(r.data)[0]})));}
 if(action==='fiscal-import'&&post)return out(await db.importFiscal(b,me.id));
 if(action==='fiscal-drafts')return post?out(await db.saveFiscalDraft(b,me.id)):out((await q('SELECT * FROM fiscal_drafts ORDER BY updated_at DESC').all()).results);
 if(['fiscal-list','fiscal-export','fiscal-pdfs'].includes(action)&&!post){
  const direction=['recebida','emitida'].includes(p.get('direction'))?p.get('direction'):'recebida',term=(p.get('q')||'').slice(0,150),from=p.get('from')||'0001-01-01',to=p.get('to')||'9999-12-31';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)deny('Período inválido.');
  const availability=p.get('availability')||'';
  if(!['','ready','pending','returns','cancelled','xml','summary'].includes(availability))deny('Disponibilidade inválida.');
  const noteType=p.get('noteType')||'';if(!['','Não classificada','Produção','Serviço','Abastecimento','Adubo','Outros'].includes(noteType))deny('Tipo inválido.');
  const typeWhere=noteType?" AND fiscal_effective_note_type(document,direction)='"+noteType+"'":'';
  const cancelled="(COALESCE(document->>'cancelled','false')='true' OR COALESCE(document->>'sefazStatus','')='2')";
  const received="EXISTS (SELECT 1 FROM incoming_invoices i WHERE (i.id=fiscal_documents.incoming_id OR i.access_key=fiscal_documents.access_key) AND i.status='Entrada dada')";
  const relatedReturn="EXISTS (SELECT 1 FROM fiscal_documents ret WHERE ret.document->>'purpose'='4' AND ret.document->'referencedKeys' @> jsonb_build_array(fiscal_documents.access_key) AND ret.id<>fiscal_documents.id)";
  const filters={
   ready:'xml IS NOT NULL AND NOT '+cancelled+' AND NOT '+received,
   pending:'NOT '+cancelled+' AND NOT '+received,
   returns:"(document->>'purpose'='4' OR "+relatedReturn+")",
   cancelled,xml:'xml IS NOT NULL',summary:'xml IS NULL'
  };
  const availabilityWhere=availability?' AND ('+filters[availability]+')':'';
  const pattern='%'+term.replace(/[\\%_]/g,'\\$&')+'%',page=Math.max(0,Math.min(100000,Math.floor(Number(p.get('page'))||0)));
  // A payment tag in the XML is not proof of payment. Only settled local installments count.
  // Match by access key as well: invoices may have entered Financeiro before the fiscal import.
  const settled=direction==='recebida'?` AND NOT EXISTS (
   SELECT 1 FROM incoming_invoices i WHERE (i.id=fiscal_documents.incoming_id OR i.access_key=fiscal_documents.access_key)
    AND i.status='Entrada dada'
    AND EXISTS (SELECT 1 FROM payables paid WHERE paid.invoice_id=i.id)
    AND NOT EXISTS (SELECT 1 FROM payables pending WHERE pending.invoice_id=i.id AND pending.paid_on IS NULL)
  )`:'';
  const where=" WHERE direction=? AND COALESCE(document->>'issued','')>=? AND COALESCE(document->>'issued','')<=? AND (access_key ILIKE ? OR document::text ILIKE ?)"+settled+availabilityWhere+typeWhere;
  if(action==='fiscal-pdfs'){
   const rows=(await q("SELECT access_key,document-'reference'-'fiscalItems'-'items' AS document,xml,xml IS NOT NULL AS complete FROM fiscal_documents"+where+" ORDER BY document->>'issued' DESC,id DESC LIMIT 501",direction,from,to,pattern,pattern).all()).results;
   if(rows.length>500)deny('Selecione um período menor: até 500 notas por exportação.');
   if(!rows.length)deny('Nenhuma nota encontrada nos filtros.');
   for(const row of rows)if(row.document.model==='NFSE')row.pdf=await nfsePdf(db,row.access_key);
   return new Response(await pdfZip(rows),{headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="UAL-notas-PDF.zip"','Cache-Control':'no-store'}});
  }
  if(action==='fiscal-export'){
   const rows=(await q(`SELECT access_key,document->>'issued' AS issued,document->>'number' AS number,document->>'series' AS series,
    CASE WHEN direction='emitida' THEN COALESCE(document->'recipient'->>'xNome',document->>'recipientName') ELSE document->>'supplierName' END AS party,
    CASE WHEN direction='emitida' THEN document->>'recipientDocument' ELSE document->>'supplierDocument' END AS party_document,
    document->>'totalCents' AS total_cents,document->>'purpose' AS purpose,xml IS NOT NULL AS complete,
    COALESCE(document->>'cancelled','false')='true' OR COALESCE(document->>'sefazStatus','')='2' AS cancelled
    FROM fiscal_documents`+where+" ORDER BY document->>'issued' DESC,id DESC",direction,from,to,pattern,pattern).all()).results;
   const file=await fiscalWorkbook(rows,{direction,from,to});return new Response(new Uint8Array(file),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="UAL-Notas-'+(direction==='emitida'?'Emitidas':'Recebidas')+'.xlsx"','Cache-Control':'no-store'}});
  }
  const totals=await q("SELECT count(*)::integer AS total,COALESCE(sum((document->>'totalCents')::bigint),0)::text AS cents FROM fiscal_documents"+where,direction,from,to,pattern,pattern).first();
  const rows=(await q('SELECT id,access_key,direction,document,fiscal_effective_note_type(document,direction) AS note_type,source,incoming_id,xml IS NOT NULL AS complete,'+received+' AS received,'+relatedReturn+' AS has_return FROM fiscal_documents'+where+' ORDER BY document->>\'issued\' DESC,id DESC LIMIT 100 OFFSET ?',direction,from,to,pattern,pattern,page*100).all()).results;
  return out({...totals,rows,page,sync:await automaticFiscalStatus(db),nfse:await nfseStatus(db)});
 }
 if(action==='fiscal-xml'&&!post){const d=await q('SELECT access_key,xml FROM fiscal_documents WHERE id=?',Number(p.get('id'))).first();if(!d?.xml)deny('XML completo ainda não disponível.',404);return new Response(new Uint8Array(d.xml),{headers:{'Content-Type':'application/xml','Content-Disposition':'attachment; filename="'+d.access_key+'.xml"','Cache-Control':'no-store'}});}
 if(action==='fiscal-document'&&!post){
  const d=await q('SELECT id,access_key,direction,document,fiscal_effective_note_type(document,direction) AS note_type,incoming_id,xml IS NOT NULL AS complete,EXISTS (SELECT 1 FROM incoming_invoices i WHERE (i.id=fiscal_documents.incoming_id OR i.access_key=fiscal_documents.access_key) AND i.status=\'Entrada dada\') AS received FROM fiscal_documents WHERE id=?',Number(p.get('id'))).first();if(!d)deny('Nota não encontrada.',404);
  const columns="id,access_key,document->>'number' AS number,document->>'series' AS series,document->>'issued' AS issued,document->>'supplierName' AS supplier,document->>'totalCents' AS total_cents,COALESCE(document->>'cancelled','false')='true' OR COALESCE(document->>'sefazStatus','')='2' AS cancelled";
  d.relatedReturns=(await q('SELECT '+columns+" FROM fiscal_documents WHERE document->>'purpose'='4' AND document->'referencedKeys' @> ?::jsonb AND id<>? ORDER BY document->>'issued',id",JSON.stringify([d.access_key]),d.id).all()).results;
  const keys=d.document.referencedKeys||[];d.references=keys.length?(await q('SELECT '+columns+' FROM fiscal_documents WHERE access_key=ANY(?::text[]) AND id<>? ORDER BY id',keys,d.id).all()).results:[];
  return out(d);
 }
 if(action==='fiscal-entry'&&post){
  if(!can(me,'invoices.write'))deny('Sem permissão para notas de entrada.',403);
  const d=await q('SELECT * FROM fiscal_documents WHERE id=?',b.id).first();if(!d||d.direction!=='recebida'||!d.xml)deny('Selecione uma nota recebida com XML completo.');
  if(d.document.cancelled||d.document.sefazStatus==='2')deny('Nota cancelada: revise o estoque já registrado antes de qualquer nova entrada.');
  let incoming=await q('SELECT id FROM incoming_invoices WHERE access_key=?',d.access_key).first();
  if(!incoming){try{incoming=d.model==='NFSE'?await db.importServiceInvoice(d.id,me.id):await db.importInvoice({file:Buffer.from(d.xml).toString('base64')},me.id)}catch(e){if(e.status!==409&&e.code!=='23505')throw e;incoming=await q('SELECT id FROM incoming_invoices WHERE access_key=?',d.access_key).first();if(!incoming)throw e;}}
  await db.linkFiscalEntry(d.id,incoming.id,me.id);
  return out({id:incoming.id});
 }
 if(action==='fiscal-automation'&&post){if(b.enabled!==false)deny('Configure o certificado para ativar a busca automática.');return out(await db.pauseFiscalAutomation(me.id));}
 if(action==='fiscal-certificate'){
  const existing=await q('SELECT encrypted,metadata,updated_at FROM fiscal_certificates WHERE id=1').first();
  if(!post)return out({present:!!existing,metadata:existing?.metadata,updated_at:existing?.updated_at,automatic:await automaticFiscalStatus(db),vaultReady:fiscalVaultReady()});
  if(b.file!==undefined&&(typeof b.file!=='string'||b.file.length>1400000))deny('Selecione o arquivo A1.');if(!b.file&&!existing)deny('Selecione o arquivo A1.');
  const pfx=b.file?Buffer.from(b.file,'base64'):openCertificate(existing.encrypted,b.password);
  try{const {metadata}=readCertificate(pfx,b.password),automaticPassword=b.automatic===true?sealAutomationPassword(b.password,metadata.fingerprint):null;return out(await db.saveFiscalCertificate(b.file?sealCertificate(pfx,b.password):existing.encrypted,metadata,me.id,automaticPassword));}finally{pfx.fill(0)}
 }
 if(action==='fiscal-sync'&&post){const nfse=await runNfseSync(db,me.id);let result;try{result=await runManualFiscalSync(db,me.id)}catch(e){result={error:true,message:e.message};}return out({...result,nfse});}
 deny('Operação fiscal não disponível.',405);
}

