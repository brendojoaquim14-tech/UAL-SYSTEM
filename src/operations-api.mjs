import {parseNfe} from './nfe.mjs';
import {can,deny} from './access.mjs';
import {readMetricWorkbook} from './metrics.mjs';
export async function operationsApi({action,req,db,me,b,post,out,q}){
 if(!['invoices','invoice','invoice-xml','invoice-import','invoice-settings','payables','metrics','metric-import','metric-generate'].includes(action))return null;
 const metric=action.startsWith('metric'),permission=action==='payables'?(post?'invoices.pay':'invoices.view'):action==='invoice-settings'?(post?'invoices.configure':'invoices.view'):action==='metric-generate'?'apps.write':(metric?'metrics':'invoices')+(post?'.write':'.view');
 if(!can(me,permission))deny('Seu perfil não permite esta operação.',403);
 const params=new URL(req.url).searchParams;
 if(action==='invoice-settings'){if(post)return out(await db.saveRecipients(b,me.id));return out(await q('SELECT * FROM company_settings WHERE id=1').first());}
 if(action==='invoice-import'&&post)return out(await db.importInvoice(b,me.id));
 if(action==='invoice'&&post)return out(await db.saveInvoice(b,me.id));
 if(['invoice','invoice-xml'].includes(action)&&!post){
  const id=Number(params.get('id'));if(!Number.isSafeInteger(id)||id<1)deny('Nota inválida.');
  const r=await q(action==='invoice-xml'?'SELECT xml,access_key FROM incoming_invoices WHERE id=?':`SELECT i.id,i.document,i.xml,i.mappings,i.status,i.created_at,i.created_by,i.confirmed_at,i.confirmed_by,i.version,i.payment_plan,i.stock_conversions,i.stock_already_counted,i.stock_reason,fiscal_effective_note_type(i.document || jsonb_strip_nulls(jsonb_build_object('noteType',f.document->'noteType')), 'recebida') AS note_type, COALESCE(f.document->>'noteType',i.document->>'noteType','Não classificada')<>'Não classificada' AS has_classification FROM incoming_invoices i LEFT JOIN fiscal_documents f ON f.access_key=i.access_key WHERE i.id=?`,id).first();if(!r)deny('Nota inexistente.',404);
  if(action==='invoice-xml')return new Response(new Uint8Array(r.xml),{headers:{'Content-Type':'application/xml','Content-Disposition':'attachment; filename="'+r.access_key+'.xml"','Cache-Control':'no-store'}});if(r.document.model!=='NFSE'&&r.document.items.some(item=>!Object.hasOwn(item,'ncm'))){const parsed=parseNfe(Buffer.from(r.xml).toString('base64'),[r.document.recipientDocument]);r.document={...r.document,items:parsed.document.items};}delete r.xml;r.stockUnits=Object.fromEntries((await q('SELECT p.id AS product_id,s.unit FROM products p JOIN stock_products s ON s.product_id=COALESCE(p.family_id,p.id)').all()).results.map(p=>[p.product_id,p.unit]));return out(r);
 }
 if(action==='invoices'&&!post){
  const page=Math.max(0,Math.min(1000000,Number(params.get('page'))||0)),term=(params.get('q')||'').slice(0,150),pattern='%'+term.replace(/[\\%_]/g,'\\$&')+'%';
  const where=" WHERE (document->>'number' ILIKE ? OR document->>'supplierName' ILIKE ? OR access_key ILIKE ? OR document->>'supplierDocument' ILIKE ?)";
  const count=(await q('SELECT count(*)::integer AS total FROM incoming_invoices'+where,pattern,pattern,pattern,pattern).first()).total;
  const rows=(await q('SELECT id,document,status,version,confirmed_by FROM incoming_invoices'+where+' ORDER BY id DESC LIMIT 50 OFFSET ?',pattern,pattern,pattern,pattern,Math.floor(page)*50).all()).results;return out({rows,total:count,page:Math.floor(page)});
 }
 if(action==='metrics'){if(post)return out(await db.saveMetric(b,me.id));return out((await q('SELECT * FROM metrics ORDER BY id').all()).results);}
 if(action==='payables'){
  if(post)return out(await db.settlePayable(b,me.id));
  const page=Math.max(0,Math.min(1000000,Math.floor(Number(params.get('page'))||0))),status=params.get('status')||'open',pattern='%'+(params.get('q')||'').slice(0,150).replace(/[\\%_]/g,'\\$&')+'%';
  const where=" FROM payables p JOIN incoming_invoices i ON i.id=p.invoice_id WHERE (i.document->>'supplierName' ILIKE ? OR i.document->>'number' ILIKE ?)"+(status==='paid'?' AND paid_on IS NOT NULL':status==='open'?' AND paid_on IS NULL':'');
  const summary=await q('SELECT count(*)::integer AS total,COALESCE(sum(amount_cents),0)::text AS cents'+where,pattern,pattern).first();
  const rows=(await q("SELECT p.id,p.invoice_id,p.installment,COALESCE((i.payment_plan->'installments'->(p.position-1)->'boleto') = 'true'::jsonb,false) AS boleto,p.due::text,p.amount_cents::text,p.paid_on::text,p.paid_by,p.notes,p.version,i.document->>'number' AS number,i.document->>'supplierName' AS supplier"+where+' ORDER BY p.due,p.id LIMIT 50 OFFSET ?',pattern,pattern,page*50).all()).results;return out({...summary,rows,page});
 }
 if(action==='metric-import'&&post){if(!can(me,'products.view'))deny('A importação exige consulta de produtos.',403);const products=(await q('SELECT id,data FROM products ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)}));return out(await readMetricWorkbook(b.file,products));}
 if(action==='metric-generate'&&post)return out(await db.createSchedule(b,me.id));
 deny('Método não permitido.',405);
}


