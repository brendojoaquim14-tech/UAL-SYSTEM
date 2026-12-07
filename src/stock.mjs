import {deny,can} from './access.mjs';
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
 unit=unitKey(unit);if(!unit||unit.length>20)deny('Informe a unidade de estoque.');
 if(!(await client.query('SELECT id FROM products WHERE id=$1',[productId])).rows.length)deny('Produto inexistente.');
 await client.query('INSERT INTO stock_products(product_id,unit) VALUES($1,$2) ON CONFLICT DO NOTHING',[productId,unit]);
 const s=(await client.query('SELECT * FROM stock_products WHERE product_id=$1 FOR UPDATE',[productId])).rows[0];if(unit!==s.unit)deny('Este produto já usa '+s.unit+' no estoque. Confira a conversão do item.');return s;
}
export async function postReceipt(client,invoice,document,mappings,conversions,user,alreadyCounted=false){
 const normalized={};
 // Fixed lock order keeps multi-product receipts independent of XML ordering.
 const items=[...document.items].sort((a,b)=>mappings[a.line]-mappings[b.line]);
 for(const i of items){const conv=conversions[i.line];if(!conv||!conv.unit||!Number.isFinite(Number(conv.factor))||Number(conv.factor)<=0)deny('Confira a conversão de estoque de todos os itens.');
  const factor=quantity(conv.factor),qty=quantity(Number(i.quantity)*factor);if(qty<=0)deny('A quantidade convertida deve ser maior que zero.');
  const setting=await lockStock(client,mappings[i.line],conv.unit);normalized[i.line]={unit:setting.unit,factor};
  if(alreadyCounted&&!setting.counted_at)deny('Registre primeiro a contagem física dos produtos desta nota.');
  if(!alreadyCounted){
  await client.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,invoice_id,invoice_line,notes) VALUES($1,$2,$3,\'Entrada NF-e\',$4,$5,$6,$7)',[mappings[i.line],qty,setting.unit,user.name,invoice.id,i.line,'NF '+document.number+' · '+i.description]);
  await client.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[mappings[i.line]]);
  }
  await client.query('UPDATE supplier_product_links SET stock_unit=$1,stock_factor=$2,source_unit=$3 WHERE supplier_id=$4 AND supplier_code=$5',[setting.unit,factor,i.unit,invoice.supplier_id,i.code]);
 }
 return normalized;
}
export function createStockStore(transaction){
 async function actor(c,id,key){const u=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[id])).rows[0];if(!u?.active||!can(u,key))deny('Seu perfil não permite esta operação.',403);return u;}
 return {
  async saveApplication(b,uid){return transaction(async c=>{const user=await actor(c,uid,'apps.write'),old=(await c.query('SELECT * FROM apps WHERE id=$1 FOR UPDATE',[b.id])).rows[0];if(!old||old.version!==b.version)deny('Registro atualizado em outra sessão. Reabra a aplicação.',409);const previous=JSON.parse(old.data);if(old.schedule&&[1,2,5].some(i=>String(previous[i])!==String(b.data[i])))deny('A aplicação gerada mantém área, produto e ciclo originais.');if((await c.query('SELECT app_id FROM stock_usage WHERE app_id=$1 AND active=true',[b.id])).rows.length)deny('Estorne a baixa de estoque antes de alterar esta aplicação.');await c.query('UPDATE apps SET data=$1,actor=$2,version=version+1 WHERE id=$3',[JSON.stringify(b.data),user.name,b.id]);return {ok:true};})},
  async countStock(b,uid){return transaction(async c=>{const user=await actor(c,uid,'stock.write');if(!Number.isSafeInteger(b.productId))deny('Selecione o produto.');const amount=quantity(b.quantity),setting=await lockStock(c,b.productId,b.unit);if(setting.version!==b.version)deny('O estoque mudou. Reabra a contagem antes de salvar.',409);if(typeof b.notes!=='string'||b.notes.length>2000||setting.counted_at&&b.notes.trim().length<5)deny('Informe o motivo da nova contagem.');
   const current=Number((await c.query('SELECT COALESCE(sum(quantity),0)::text AS balance FROM stock_moves WHERE product_id=$1',[b.productId])).rows[0].balance),delta=round6(amount-current);
   await c.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,notes) VALUES($1,$2,$3,\'Contagem\',$4,$5)',[b.productId,delta,setting.unit,user.name,b.notes||'Contagem inicial']);
   await c.query('UPDATE stock_products SET counted_at=now(),version=version+1 WHERE product_id=$1',[b.productId]);return {balance:amount};
  })},
  async productFromInvoice(b,uid){return transaction(async c=>{const user=await actor(c,uid,'products.write');if(!can(user,'invoices.write'))deny('Seu perfil não permite traduzir notas.',403);const invoice=(await c.query('SELECT document,status FROM incoming_invoices WHERE id=$1',[b.invoiceId])).rows[0],item=invoice?.document.items.find(i=>i.line===b.line);if(!item||invoice.status!=='Pendente')deny('Selecione um item de nota pendente.');if(typeof b.name!=='string'||!b.name.trim()||b.name.length>300||typeof b.unit!=='string'||!b.unit.trim()||b.unit.length>20)deny('Informe nome e unidade.');
   await c.query('LOCK TABLE products IN EXCLUSIVE MODE');const id=Number((await c.query('SELECT COALESCE(max(id),0)+1 AS id FROM products')).rows[0].id);if(id>1000)deny('Limite de 1000 produtos atingido.');
   const data=Array(19).fill('');data[0]=b.name.trim();data[5]=unitKey(b.unit);data[15]=invoice.document.supplierName;data[17]='Em análise';data[18]='Cadastrado pela tradução da NF '+invoice.document.number+'. Descrição original: '+item.description;
   await c.query('INSERT INTO products(id,data,actor) VALUES($1,$2,$3)',[id,JSON.stringify(data),user.name]);await lockStock(c,id,b.unit);return {id,data};
  })},
  async consumeStock(b,uid){return transaction(async c=>{
   const user=await actor(c,uid,'stock.write');if(!can(user,'apps.view'))deny('A baixa exige consulta do fito.',403);
   const app=(await c.query('SELECT * FROM apps WHERE id=$1 FOR UPDATE',[b.appId])).rows[0];if(!app)deny('Aplicação inexistente.');if(app.version!==b.version)deny('Aplicação alterada. Reabra a tela.',409);
   const data=JSON.parse(app.data),usage=(await c.query('SELECT * FROM stock_usage WHERE app_id=$1 FOR UPDATE',[app.id])).rows[0];
   if(typeof b.notes!=='string'||b.notes.length>2000)deny('Observação inválida.');
   if(b.reverse){if(!usage?.active)deny('Esta aplicação não possui baixa ativa.');if(b.notes.trim().length<5)deny('Informe o motivo do estorno.');const move=(await c.query('SELECT * FROM stock_moves WHERE id=$1',[usage.movement_id])).rows[0];await lockStock(c,move.product_id,move.unit);await c.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,app_id,notes) VALUES($1,$2,$3,\'Estorno de consumo\',$4,$5,$6)',[move.product_id,-Number(move.quantity),move.unit,user.name,app.id,b.notes]);await c.query('UPDATE stock_usage SET active=false WHERE app_id=$1',[app.id]);await c.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[move.product_id]);return {ok:true};}
   if(usage?.active)deny('O consumo desta aplicação já foi baixado.',409);if(data[6]!=='Realizado')deny('Somente aplicações realizadas podem ter baixa de estoque.');if(data[0]>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()))deny('Não é possível baixar uma aplicação com data futura.');
   const productId=Number(data[2]),setting=(await c.query('SELECT * FROM stock_products WHERE product_id=$1',[productId])).rows[0];if(!setting)deny('Defina a unidade e confira o estoque do produto.');await lockStock(c,productId,setting.unit);
   const area=JSON.parse((await c.query('SELECT data FROM areas WHERE id=$1',[Number(data[1])])).rows[0]?.data||'[]'),result=applicationQuantity(app,area,setting.unit);if(result.error)deny(result.error);
   const balance=Number((await c.query('SELECT COALESCE(sum(quantity),0)::text AS balance FROM stock_moves WHERE product_id=$1',[productId])).rows[0].balance);if(result.quantity>balance)deny('Saldo insuficiente para esta baixa. Confira a contagem e as entradas.');
   const movement=(await c.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,app_id,notes) VALUES($1,$2,$3,\'Consumo fito\',$4,$5,$6) RETURNING id',[productId,-result.quantity,setting.unit,user.name,app.id,b.notes])).rows[0];await c.query('INSERT INTO stock_usage(app_id,movement_id,active) VALUES($1,$2,true) ON CONFLICT(app_id) DO UPDATE SET movement_id=EXCLUDED.movement_id,active=true',[app.id,movement.id]);await c.query('UPDATE stock_products SET version=version+1 WHERE product_id=$1',[productId]);return {quantity:result.quantity,unit:setting.unit};
  })}
 };
}
