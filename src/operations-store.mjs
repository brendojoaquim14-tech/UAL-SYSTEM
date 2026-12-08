import {normalizeMetricDose,number,calculateDose} from './dose-calculations.mjs';
import {can,deny} from './access.mjs';
import {parseNfe,validDocument,dateOK} from './nfe.mjs';
import {validateMetric} from './metrics.mjs';
import {postReceipt,unitKey} from './stock.mjs';
export function createOperationsStore(transaction){
 async function actor(client,id,permission){const {rows}=await client.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[id]);const user=rows[0];if(!user?.active||!can(user,permission))deny('Seu perfil não permite esta operação.',403);return user;}
 const audit=(c,user,action,entity,id,before,after)=>c.query('INSERT INTO audit(actor,action,entity,record,previous,current) VALUES($1,$2,$3,$4,$5,$6)',[user.name,action,entity,id,before?JSON.stringify(before):null,after?JSON.stringify(after):null]);
 const conflict=()=>deny('Registro atualizado em outra sessão. Reabra a tela.',409);
 return {
  async saveRecipients(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'invoices.configure');
   if(!Array.isArray(b.recipients)||b.recipients.length>30)deny('Informe até 30 documentos.');
   const recipients=[...new Set(b.recipients.map(v=>String(v).replace(/\D/g,'')))];if(!recipients.length||recipients.some(v=>!validDocument(v)))deny('Informe CNPJs ou CPFs válidos.');
   const old=(await c.query('SELECT * FROM company_settings WHERE id=1 FOR UPDATE')).rows[0];if(old.version!==b.version)conflict();
   await c.query('UPDATE company_settings SET recipients=$1,version=version+1 WHERE id=1',[JSON.stringify(recipients)]);await audit(c,user,'Alteração','Destinatários NF-e',1,old.recipients,recipients);return {ok:true};
  })},
  async importInvoice(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'invoices.write'),settings=(await c.query('SELECT recipients FROM company_settings WHERE id=1 FOR SHARE')).rows[0];
   const parsed=parseNfe(b.file,settings.recipients),d=parsed.document;
   if((await c.query('SELECT id FROM incoming_invoices WHERE access_key=$1',[d.key])).rows.length)deny('Esta NF-e já foi importada (mesma chave).',409);
   const supplier=(await c.query('INSERT INTO suppliers(document,name) VALUES($1,$2) ON CONFLICT(document) DO UPDATE SET document=EXCLUDED.document RETURNING id',[d.supplierDocument,d.supplierName])).rows[0];
   const links=(await c.query('SELECT supplier_code,product_id,stock_unit,stock_factor,source_unit FROM supplier_product_links WHERE supplier_id=$1',[supplier.id])).rows;
   const mappings=Object.fromEntries(d.items.map(i=>[i.line,links.find(l=>l.supplier_code===i.code)?.product_id||null]));
   const invoice=(await c.query('INSERT INTO incoming_invoices(access_key,supplier_id,document,xml,xml_hash,mappings,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[d.key,supplier.id,JSON.stringify(d),parsed.bytes,parsed.hash,JSON.stringify(mappings),user.name])).rows[0];
   const conversions=Object.fromEntries(d.items.map(i=>{const l=links.find(l=>l.supplier_code===i.code);return [i.line,l?.stock_unit&&l.stock_factor&&unitKey(l.source_unit)===unitKey(i.unit)?{unit:l.stock_unit,factor:Number(l.stock_factor)}:null]}));
   await c.query('UPDATE incoming_invoices SET stock_conversions=$1 WHERE id=$2',[JSON.stringify(conversions),invoice.id]);
   await audit(c,user,'Importação','Notas de entrada',invoice.id,null,{key:d.key,number:d.number,hash:parsed.hash});return invoice;
  })},
  async saveInvoice(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'invoices.write'),old=(await c.query('SELECT * FROM incoming_invoices WHERE id=$1 FOR UPDATE',[b.id])).rows[0];
   if(!old)deny('Nota inexistente.',404);if(old.version!==b.version)conflict();if(old.status!=='Pendente')deny('Esta entrada já foi confirmada.',409);
   if(!b.mappings||typeof b.mappings!=='object'||Array.isArray(b.mappings))deny('Revise os vínculos dos produtos.');
   const mappings={};for(const item of old.document.items){const id=b.mappings[item.line];if(id!=null&&(!Number.isSafeInteger(id)||!(await c.query('SELECT id FROM products WHERE id=$1',[id])).rows.length))deny('Selecione produtos cadastrados.');if(b.confirm&&!id)deny('Vincule todos os itens antes de confirmar.');mappings[item.line]=id||null;}
   const plan=b.paymentPlan;
   if(!Array.isArray(plan)||plan.length>120||(b.confirm&&!plan.length))deny('Informe as parcelas para pagamento.');
   for(const p of plan)if(!p||typeof p.number!=='string'||!p.number.trim()||p.number.length>60||!Number.isSafeInteger(p.totalCents)||p.totalCents<=0||(p.due!==''||b.confirm)&&!dateOK(p.due))deny('Confira o número, vencimento e valor de cada parcela.');
   const sum=plan.reduce((n,p)=>n+p.totalCents,0);if(!Number.isSafeInteger(sum))deny('Soma das parcelas acima do limite.');
   const reason=typeof b.paymentReason==='string'?b.paymentReason.trim():'';
   if(b.confirm&&sum!==old.document.totalCents&&reason.length<5)deny('A soma das parcelas difere do total da nota. Informe o motivo (ex.: desconto ou parte já paga).');
   if(reason.length>2000)deny('Motivo muito longo.');
   if(b.confirm!==undefined&&typeof b.confirm!=='boolean')deny('Confirmação inválida.');
   let conversions=b.conversions||{};if(typeof conversions!=='object'||Array.isArray(conversions))deny('Revise as conversões de estoque.');
   const alreadyCounted=b.stockAlreadyCounted===true,stockReason=typeof b.stockReason==='string'?b.stockReason.trim():'';
   if(stockReason.length>2000||alreadyCounted&&stockReason.length<5)deny('Explique por que a mercadoria já está incluída na contagem.');
   const status=b.confirm?'Entrada dada':'Pendente';
   await c.query('UPDATE incoming_invoices SET mappings=$1,status=$2,version=version+1,confirmed_by=$3,confirmed_at=CASE WHEN $4 THEN now() ELSE NULL END WHERE id=$5',[JSON.stringify(mappings),status,b.confirm?user.name:null,!!b.confirm,b.id]);
   if(b.confirm)for(const item of old.document.items)await c.query('INSERT INTO supplier_product_links(supplier_id,supplier_code,product_id) VALUES($1,$2,$3) ON CONFLICT(supplier_id,supplier_code) DO UPDATE SET product_id=EXCLUDED.product_id',[old.supplier_id,item.code,mappings[item.line]]);
   if(b.confirm)conversions=await postReceipt(c,old,old.document,mappings,conversions,user,alreadyCounted);
   await c.query('UPDATE incoming_invoices SET stock_conversions=$1 WHERE id=$2',[JSON.stringify(conversions),b.id]);
   await c.query('UPDATE incoming_invoices SET stock_already_counted=$1,stock_reason=$2 WHERE id=$3',[alreadyCounted,stockReason,b.id]);
   await c.query('UPDATE incoming_invoices SET payment_plan=$1 WHERE id=$2',[JSON.stringify({installments:plan,reason}),b.id]);
   if(b.confirm)for(const [i,p] of plan.entries())await c.query('INSERT INTO payables(invoice_id,position,installment,due,amount_cents) VALUES($1,$2,$3,$4,$5)',[b.id,i+1,p.number,p.due,p.totalCents]);
   await audit(c,user,b.confirm?'Confirmação':'Vinculação','Notas de entrada',b.id,{status:old.status,mappings:old.mappings,paymentPlan:old.payment_plan},{status,mappings,paymentPlan:plan,reason,alreadyCounted,stockReason,conversions});return {ok:true};
  })},
  async settlePayable(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'invoices.pay'),old=(await c.query('SELECT * FROM payables WHERE id=$1 FOR UPDATE',[b.id])).rows[0];
   if(!old)deny('Conta a pagar inexistente.',404);if(old.version!==b.version)conflict();
   if(typeof b.notes!=='string'||b.notes.length>2000)deny('Revise a observação.');
   if(b.reverse){if(!old.paid_on)deny('Esta parcela está em aberto.');if(b.notes.trim().length<5)deny('Informe o motivo do estorno.');}
   else{if(old.paid_on)deny('Esta parcela já foi paga.',409);if(!dateOK(b.paidOn))deny('Informe a data do pagamento.');const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());if(b.paidOn>today)deny('A data do pagamento não pode estar no futuro.');}
   const after={paidOn:b.reverse?null:b.paidOn,paidBy:b.reverse?null:user.name,notes:b.notes.trim()};
   await c.query('UPDATE payables SET paid_on=$1,paid_by=$2,notes=$3,version=version+1 WHERE id=$4',[after.paidOn,after.paidBy,after.notes,b.id]);
   await audit(c,user,b.reverse?'Estorno de baixa':'Baixa manual','Contas a pagar',b.id,old,after);return {ok:true};
  })},
  async saveMetric(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'metrics.write'),d=validateMetric(b);
   const ids=[...new Set(d.entries.map(e=>e.productId).filter(Boolean))];
   for(const id of ids)if(!(await c.query('SELECT id FROM products WHERE id=$1',[id])).rows.length)deny('Produto não encontrado: '+id);
   let id=b.id,old;
   if(id){old=(await c.query('SELECT * FROM metrics WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!old)deny('Métrica inexistente.',404);if(old.version!==b.version)conflict();await c.query('UPDATE metrics SET name=$1,reference=$2,source=$3,parcel=$4,entries=$5,active=$6,actor=$7,version=version+1,updated_at=now() WHERE id=$8',[d.name,d.reference,d.source,d.parcel,JSON.stringify(d.entries),d.active,user.name,id]);}
   else id=(await c.query('INSERT INTO metrics(name,reference,source,parcel,entries,active,actor) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[d.name,d.reference,d.source,d.parcel,JSON.stringify(d.entries),d.active,user.name])).rows[0].id;
   await audit(c,user,old?'Alteração':'Inclusão','Métricas',id,old,d);return {id};
  })},
  async generateMetric(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'apps.write');if(!can(user,'metrics.view')||!can(user,'areas.view')||!can(user,'products.view'))deny('Seu perfil não permite aplicar métricas.',403);
   const metric=(await c.query('SELECT * FROM metrics WHERE id=$1 FOR SHARE',[b.metricId])).rows[0];
   if(!metric||!metric.active)deny('Selecione uma métrica ativa.');if(metric.version!==b.version)conflict();if(!metric.reference)deny('Defina na métrica se os dias se referem à poda ou à colheita.');
   if(!Number.isSafeInteger(b.areaId)||!/^\d{4}\.[12]$/.test(b.cycle)||typeof b.responsible!=='string'||!b.responsible.trim()||b.responsible.length>200)deny('Selecione a área, ciclo e responsável.');
   const area=(await c.query('SELECT data FROM areas WHERE id=$1',[b.areaId])).rows[0];if(!area)deny('Área inexistente.');const areaHa=Number(JSON.parse(area.data)[2]);
   let baseDate=b.baseDate;
   if(metric.reference==='poda')baseDate=JSON.parse((await c.query('SELECT data FROM prunings WHERE data::jsonb->>0=$1 AND data::jsonb->>1=$2 FOR SHARE',[String(b.areaId),b.cycle])).rows[0]?.data||'[]')[2];
   if(!dateOK(baseDate))deny(metric.reference==='poda'?'Cadastre a poda desta área e ciclo.':'Informe a data de colheita de referência.');
   if(metric.reference==='poda'&&b.baseDate!==undefined&&b.baseDate!==baseDate)deny('A data de poda mudou. Reabra a prévia antes de gerar.',409);
   const entries=metric.entries.map(normalizeMetricDose);
   if(entries.some((e,i)=>number(e.dose)!==number(metric.entries[i].dose)))deny('As doses da métrica precisam ser recalculadas. Abra a métrica, confira os cálculos e salve antes de gerar.');
    if(entries.some(e=>!Number.isInteger(e.dap)))deny('Preencha o DAP de todos os itens antes de gerar o fito.');
   if(!entries.length||entries.some(e=>!e.productId))deny('Vincule todos os produtos da métrica antes de gerar.');
   if(entries.some(e=>e.dose===''||e.dose==null||!e.unit))deny('Confira a dose e a unidade de todos os itens da métrica.');
   await c.query('LOCK TABLE apps IN EXCLUSIVE MODE');
   if((await c.query('SELECT id FROM apps WHERE metric_id=$1 AND data::jsonb->>1=$2 AND data::jsonb->>5=$3 LIMIT 1',[metric.id,String(b.areaId),b.cycle])).rows.length)deny('Esta métrica já foi aplicada nesta área e ciclo. Edite os lançamentos existentes.',409);
   let id=(await c.query('SELECT COALESCE(MAX(id),0) AS id FROM apps')).rows[0].id;
   for(const e of entries){
    if(!(await c.query('SELECT id FROM products WHERE id=$1',[e.productId])).rows.length)deny('Produto da métrica não existe mais.');
    const date=new Date(baseDate+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+e.dap);const scheduled=date.toISOString().slice(0,10);
    const data=[scheduled,String(b.areaId),String(e.productId),b.responsible.trim(),e.notes||'',b.cycle,'Realizado'];
    await c.query('INSERT INTO apps(id,data,actor,schedule,metric_id,metric_line) VALUES($1,$2,$3,$4,$5,$6)',[++id,JSON.stringify(data),user.name,JSON.stringify({...e,costHa:calculateDose(e).costHa,metricName:metric.name,metricVersion:metric.version,reference:metric.reference,baseDate,areaHa}),metric.id,e.id]);
   }
   await audit(c,user,'Geração','Métricas',metric.id,null,{areaId:b.areaId,cycle:b.cycle,baseDate,quantity:entries.length});return {count:entries.length};
  })}
 };
}

