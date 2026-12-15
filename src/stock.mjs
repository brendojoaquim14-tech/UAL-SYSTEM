import {parseNfe} from './nfe.mjs';
import {deny,can} from './access.mjs';
import {familyId,insertDose} from './product-families.mjs';
export const round6=n=>Math.round((n+Number.EPSILON)*1000000)/1000000;
export function quantity(n){if(n===''||n==null||!Number.isFinite(Number(n))||Number(n)<0||Number(n)>1000000000)deny('Informe uma quantidade entre 0 e 1 bilhão.');return round6(Number(n));}
export const unitKey=u=>({l:'L',lt:'L',litro:'L',litros:'L',ml:'ml',kg:'kg',quilo:'kg',quilos:'kg',g:'g',gr:'g',un:'un',und:'un',unid:'un',unidade:'un',unidades:'un'})[String(u||'').trim().toLowerCase()]||String(u||'').trim();
export function unitConvert(amount,from,to){from=unitKey(from);to=unitKey(to);if(!from||!to)return null;if(from===to)return round6(amount);const factors={'ml:L':.001,'L:ml':1000,'g:kg':.001,'kg:g':1000};const factor=factors[from+':'+to];return factor?round6(amount*factor):null;}
export function applicationQuantity(app,area,unit){
 const s=app.schedule;if(!s||s.dose===''||s.dose==null||!s.unit)return {error:'Dose ou unidade não conferida na métrica'};
 const dose=Number(String(s.dose).replace(',','.')),ha=Number(s.areaHa??area?.[2]);
 if(!Number.isFinite(dose)||dose<0||!Number.isFinite(ha)||ha<=0)return {error:'Dose ou hectares inválidos'};
 const converted=unitConvert(dose*ha,s.unit,unit);if(converted===null)return {error:'Conversão não definida: '+s.unit+' → '+(unit||'estoque sem unidade')};
 if(converted>1000000000)return {error:'Quantidade acima do limite'};
 return {quantity:converted,dose,ha,sourceUnit:s.unit};
}
export async function lockStock(client,productId,unit){
 productId=await familyId(client,productId);
 unit=unitKey(unit);if(!unit||unit.length>20)deny('Informe a unidade de estoque.');
 if(!(await client.query('SELECT id FROM products WHERE id=$1',[productId])).rows.length)deny('Produto inexistente.');
 await client.query('INSERT INTO stock_products(product_id,unit) VALUES($1,$2) ON CONFLICT DO NOTHING',[productId,unit]);
 const s=(await client.query('SELECT * FROM stock_products WHERE product_id=$1 FOR UPDATE',[productId])).rows[0];if(unit!==s.unit)deny('Este produto já usa '+s.unit+' no estoque. Confira a conversão do item.');return s;
}
export async function stockBalance(c,root,unit){const r=(await c.query(`SELECT COALESCE(sum(ual_stock_convert(m.quantity,m.unit,$2)),0)::text AS balance,count(*) FILTER(WHERE ual_stock_convert(m.quantity,m.unit,$2) IS NULL)::integer AS invalid FROM stock_moves m JOIN products p ON p.id=m.product_id WHERE COALESCE(p.family_id,p.id)=$1`,[root,unit])).rows[0];if(r.invalid)deny('Há movimentos históricos com unidades incompatíveis. Confira as conversões antes de movimentar este estoque.');return Number(r.balance);}
export async function postReceipt(client,invoice,document,mappings,conversions,user,alreadyCounted=false){
 const normalized={};
 // Fixed lock order keeps multi-product receipts independent of XML ordering.
 const roots={};for(const item of document.items)roots[item.line]=await familyId(client,mappings[item.line]);
 const items=[...document.items].sort((a,b)=>roots[a.line]-roots[b.line]);
 for(const i of items){const conv=conversions[i.line];if(conv?.generate===false){normalized[i.line]={unit:conv.unit,factor:conv.factor,generate:false};continue;}if(!conv||!conv.unit||!Number.isFinite(Number(conv.factor))||Number(conv.factor)<=0)deny('Confira a conversão de estoque de todos os itens.');
  const existing=(await client.query('SELECT unit FROM stock_products WHERE product_id=$1',[roots[i.line]])).rows[0];
  const setting=await lockStock(client,mappings[i.line],existing?.unit||conv.unit),converted=unitConvert(quantity(conv.factor),conv.unit,setting.unit);if(converted===null)deny('A unidade deste item é incompatível com o estoque do produto. Confira a conversão.');
  const factor=quantity(converted),qty=quantity(Number(i.quantity)*factor);if(qty<=0)deny('A quantidade convertida deve ser maior que zero.');normalized[i.line]={unit:setting.unit,factor};
  if(alreadyCounted&&!setting.counted_at)deny('Registre primeiro a contagem física dos produtos desta nota.');
  if(!alreadyCounted){
  await client.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,invoice_id,invoice_line,notes) VALUES($1,$2,$3,\'Entrada NF-e\',$4,$5,$6,$7)',[setting.product_id,qty,setting.unit,user.name,invoice.id,i.line,'NF '+document.number+' · '+i.description]);
  await client.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[setting.product_id]);
  }
  await client.query('UPDATE supplier_product_links SET stock_unit=$1,stock_factor=$2,source_unit=$3 WHERE supplier_id=$4 AND supplier_code=$5',[setting.unit,factor,i.unit,invoice.supplier_id,i.code]);
 }
 return normalized;
}
export function createStockStore(transaction){
 async function actor(c,id,key){const u=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[id])).rows[0];if(!u?.active||!can(u,key))deny('Seu perfil não permite esta operação.',403);return u;}
 return {
  async saveApplication(b,uid){return transaction(async c=>{const user=await actor(c,uid,'apps.write'),old=(await c.query('SELECT * FROM apps WHERE id=$1 FOR UPDATE',[b.id])).rows[0];if(!old||old.version!==b.version)deny('Registro atualizado em outra sessão. Reabra a aplicação.',409);const previous=JSON.parse(old.data);if((old.schedule_id||old.schedule)&&previous.slice(0,6).some((v,i)=>String(v??'')!==String(b.data[i]??'')))deny('A programação salva é fixa. Altere somente Realizado ou Não realizado.');if((await c.query('SELECT app_id FROM stock_usage WHERE app_id=$1 AND active=true',[b.id])).rows.length)deny('Estorne a baixa de estoque antes de alterar esta aplicação.');await c.query('UPDATE apps SET data=$1,actor=$2,version=version+1 WHERE id=$3',[JSON.stringify(b.data),user.name,b.id]);return {ok:true};})},
  async manualStockEntry(b,uid){return transaction(async c=>{const user=await actor(c,uid,'stock.write');if(!Number.isSafeInteger(b.productId)||typeof b.requestKey!=='string'||!/^[a-f0-9-]{36}$/.test(b.requestKey))deny('Reabra o lançamento de estoque.');const amount=quantity(b.quantity);if(amount<=0||typeof b.notes!=='string'||b.notes.trim().length<5||b.notes.length>2000)deny('Informe quantidade positiva e motivo da entrada.');const setting=await lockStock(c,b.productId,b.unit);const previous=(await c.query('SELECT * FROM stock_moves WHERE request_key=$1',[b.requestKey])).rows[0];if(previous){if(previous.product_id!==setting.product_id||Number(previous.quantity)!==amount||previous.unit!==setting.unit||previous.notes!==b.notes.trim())deny('Identificador já utilizado em outro lançamento.',409);return {id:previous.id,duplicate:true};}const result=(await c.query("INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,notes,request_key) VALUES($1,$2,$3,'Entrada manual',$4,$5,$6) RETURNING id",[setting.product_id,amount,setting.unit,user.name,b.notes.trim(),b.requestKey])).rows[0];await c.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[setting.product_id]);return result;})},
  async countStock(b,uid){return transaction(async c=>{const user=await actor(c,uid,'stock.write');if(!Number.isSafeInteger(b.productId))deny('Selecione o produto.');const amount=quantity(b.quantity),setting=await lockStock(c,b.productId,b.unit);if(setting.version!==b.version)deny('O estoque mudou. Reabra a contagem antes de salvar.',409);if(typeof b.notes!=='string'||b.notes.length>2000||setting.counted_at&&b.notes.trim().length<5)deny('Informe o motivo da nova contagem.');
   b.productId=setting.product_id;const current=await stockBalance(c,b.productId,setting.unit),delta=round6(amount-current);
   await c.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,notes) VALUES($1,$2,$3,\'Contagem\',$4,$5)',[b.productId,delta,setting.unit,user.name,b.notes||'Contagem inicial']);
   await c.query('UPDATE stock_products SET counted_at=now(),version=version+1 WHERE product_id=$1',[b.productId]);return {balance:amount};
  })},
  async productFromInvoice(b,uid){return transaction(async c=>{const user=await actor(c,uid,'products.write');if(!can(user,'invoices.write'))deny('Seu perfil não permite traduzir notas.',403);const invoice=(await c.query('SELECT document,status,xml FROM incoming_invoices WHERE id=$1 FOR UPDATE',[b.invoiceId])).rows[0],item=invoice?parseNfe(Buffer.from(invoice.xml).toString('base64'),[invoice.document.recipientDocument]).document.items.find(i=>i.line===b.line):null;if(!item||invoice.status!=='Pendente')deny('Selecione um item de nota pendente.');if(typeof b.name!=='string'||!b.name.trim()||b.name.length>300||typeof b.unit!=='string'||!b.unit.trim()||b.unit.length>20)deny('Informe nome e unidade.');
   const data=Array(19).fill('');data[0]=b.name.trim();data[5]=unitKey(b.unit);data[15]=invoice.document.supplierName;data[17]='Em análise';data[18]='Cadastrado pela tradução da NF '+invoice.document.number+'. Descrição original: '+item.description;
   const created=await insertDose(c,data,user.name);await lockStock(c,created.id,b.unit);
   await c.query('INSERT INTO fiscal_products(issuer,source_code,name,unit,ncm,data,stock_product_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(issuer,source_code) DO UPDATE SET stock_product_id=EXCLUDED.stock_product_id,version=fiscal_products.version+1',[invoice.document.supplierDocument,item.code,item.description,item.unit,item.ncm,JSON.stringify({taxes:item.taxes,cfop:item.cfop,cest:item.cest,ean:item.ean,taxUnit:item.taxUnit,taxQuantity:item.taxQuantity,fiscalProduct:item.fiscalProduct,lastPrice:item.unitPrice}),created.id]);
   await c.query('INSERT INTO audit(actor,action,entity,record,current) VALUES($1,$2,$3,$4,$5)',[user.name,'Tradução','Produto pela nota',created.id,JSON.stringify({invoiceId:b.invoiceId,line:item.line,name:data[0],unit:data[5],ncm:item.ncm,cfop:item.cfop})]);return created;
  })},
  async consumeStock(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'stock.write');if(!can(user,'apps.view'))deny('A baixa exige consulta do fito.',403);
   const app=(await c.query('SELECT * FROM apps WHERE id=$1 FOR UPDATE',[b.appId])).rows[0];if(!app)deny('Aplicação inexistente.');if(app.version!==b.version)deny('Aplicação alterada. Reabra a tela.',409);
   const data=JSON.parse(app.data),usage=(await c.query('SELECT * FROM stock_usage WHERE app_id=$1 FOR UPDATE',[app.id])).rows[0];
   if(typeof b.notes!=='string'||b.notes.length>2000)deny('Observação inválida.');
   if(b.reverse){if(!usage?.active)deny('Esta aplicação não possui baixa ativa.');if(b.notes.trim().length<5)deny('Informe o motivo do estorno.');const move=(await c.query('SELECT * FROM stock_moves WHERE id=$1',[usage.movement_id])).rows[0];const root=await familyId(c,move.product_id),current=(await c.query('SELECT unit FROM stock_products WHERE product_id=$1',[root])).rows[0],setting=await lockStock(c,root,current?.unit||move.unit),reversed=unitConvert(-Number(move.quantity),move.unit,setting.unit);if(reversed===null)deny('Confira a unidade histórica antes de estornar.');await c.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,app_id,notes) VALUES($1,$2,$3,\'Estorno de consumo\',$4,$5,$6)',[root,reversed,setting.unit,user.name,app.id,b.notes]);await c.query('UPDATE stock_usage SET active=false WHERE app_id=$1',[app.id]);await c.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[root]);return {ok:true};}
   if(usage?.active)deny('O consumo desta aplicação já foi baixado.',409);if(data[6]!=='Realizado')deny('Somente aplicações realizadas podem ter baixa de estoque.');if(data[0]>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()))deny('Não é possível baixar uma aplicação com data futura.');
   const productId=await familyId(c,Number(data[2])),setting=(await c.query('SELECT * FROM stock_products WHERE product_id=$1',[productId])).rows[0];if(!setting)deny('Defina a unidade e confira o estoque do produto.');await lockStock(c,productId,setting.unit);
   const area=JSON.parse((await c.query('SELECT data FROM areas WHERE id=$1',[Number(data[1])])).rows[0]?.data||'[]'),result=applicationQuantity(app,area,setting.unit);if(result.error)deny(result.error);
   const balance=await stockBalance(c,productId,setting.unit);if(result.quantity>balance)deny('Saldo insuficiente para esta baixa. Confira a contagem e as entradas.');
   const movement=(await c.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,app_id,notes) VALUES($1,$2,$3,\'Consumo fito\',$4,$5,$6) RETURNING id',[productId,-result.quantity,setting.unit,user.name,app.id,b.notes])).rows[0];await c.query('INSERT INTO stock_usage(app_id,movement_id,active) VALUES($1,$2,true) ON CONFLICT(app_id) DO UPDATE SET movement_id=EXCLUDED.movement_id,active=true',[app.id,movement.id]);await c.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[productId]);return {quantity:result.quantity,unit:setting.unit};
  })}
 };
}

