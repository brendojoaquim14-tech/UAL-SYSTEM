import {can,deny} from './access.mjs';
import {applicationQuantity} from './stock.mjs';
export const stockQuery=`SELECT p.id,p.data,p.family_id,p.dose_number,p.family_number,s.unit,s.counted_at,COALESCE(s.version,0) AS version,(SELECT COALESCE(sum(ual_stock_convert(m.quantity,m.unit,s.unit)),0)::text FROM stock_moves m JOIN products v ON v.id=m.product_id WHERE COALESCE(v.family_id,v.id)=p.id) AS balance,(SELECT count(*)::integer FROM stock_moves m JOIN products v ON v.id=m.product_id WHERE COALESCE(v.family_id,v.id)=p.id AND ual_stock_convert(m.quantity,m.unit,s.unit) IS NULL) AS unit_conflicts FROM products p LEFT JOIN stock_products s ON s.product_id=p.id WHERE p.family_id=p.id ORDER BY p.id`;
export async function stockApi({action,req,db,me,b,post,out,q}){
 if(!['stock','stock-entry','stock-moves','stock-use','invoice-product','planning'].includes(action))return null;
 const permission=action==='invoice-product'?'invoices.write':action==='planning'?'planning.view':'stock.'+(post?'write':'view');if(!can(me,permission))deny('Seu perfil não permite esta operação.',403);
 if(action==='invoice-product'&&post)return out(await db.productFromInvoice(b,me.id));
 if(action==='stock-entry'&&post)return out(await db.manualStockEntry(b,me.id));
 if(action==='stock-use'&&post)return out(await db.consumeStock(b,me.id));
 if(action==='stock'){
  if(post)return out(await db.countStock(b,me.id));
  return out((await q(stockQuery).all()).results.map(p=>({...p,data:JSON.parse(p.data)})));
 }
 const params=new URL(req.url).searchParams;
 if(action==='stock-moves'&&!post){const id=Number(params.get('product')),page=Math.max(0,Math.min(100000,Math.floor(Number(params.get('page'))||0)));if(!Number.isSafeInteger(id))deny('Produto inválido.');const total=(await q('SELECT count(*)::integer AS total FROM stock_moves m JOIN products p ON p.id=m.product_id WHERE COALESCE(p.family_id,p.id)=?',id).first()).total;return out({total,page,rows:(await q('SELECT m.id,m.quantity::text,m.unit,m.kind,m.actor,m.at,m.notes,m.invoice_id,m.app_id FROM stock_moves m JOIN products p ON p.id=m.product_id WHERE COALESCE(p.family_id,p.id)=? ORDER BY m.id DESC LIMIT 50 OFFSET ?',id,page*50).all()).results});}
 if(action==='planning'&&!post){
  const weeks=Math.max(1,Math.min(52,Math.floor(Number(params.get('weeks'))||12))),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()),first=new Date(today+'T00:00:00Z');first.setUTCDate(first.getUTCDate()-((first.getUTCDay()+6)%7));
  const dates=Array.from({length:weeks},(_,i)=>new Date(first.getTime()+i*7*86400000).toISOString().slice(0,10)),end=new Date(first.getTime()+weeks*7*86400000).toISOString().slice(0,10);
  const products=(await q(stockQuery).all()).results.map(p=>({...p,data:JSON.parse(p.data)})),areas=(await q('SELECT id,data FROM areas').all()).results.map(a=>({...a,data:JSON.parse(a.data)}));
  const apps=(await q("SELECT a.* FROM apps a WHERE data::jsonb->>0>=? AND data::jsonb->>0<? AND NOT EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=a.id AND u.active=true)",dates[0],end).all()).results;
  const variants=(await q('SELECT id,family_id FROM products').all()).results,byId=new Map(variants.map(p=>[p.id,p.family_id]));const required=new Map(),warnings=[];
  for(const app of apps){const d=JSON.parse(app.data),p=products.find(p=>p.id===(byId.get(Number(d[2]))||Number(d[2]))),area=areas.find(a=>a.id===Number(d[1]));if(!p){warnings.push({appId:app.id,date:d[0],reason:'Produto não encontrado'});continue}
   const result=p.unit_conflicts?{error:'Unidades históricas de estoque a conferir'}:applicationQuantity(app,area?.data,p.unit);if(result.error){warnings.push({appId:app.id,date:d[0],product:p.data[0],reason:result.error});continue}
   const week=Math.floor((Date.parse(d[0])-first.getTime())/(7*86400000)),key=p.id+':'+week;required.set(key,(required.get(key)||0)+result.quantity);
  }
  const rows=[];for(const p of products){if(!dates.some((_,i)=>required.has(p.id+':'+i)))continue;let balance=Number(p.balance);for(let i=0;i<weeks;i++){const need=required.get(p.id+':'+i)||0,opening=balance,shortage=Math.max(0,need-Math.max(0,opening));balance-=need;rows.push({productId:p.id,product:p.data[0],unit:p.unit,week:dates[i],opening,need,shortage,projected:balance,counted:!!p.counted_at});}}
  return out({dates,rows,warnings,from:dates[0],to:end});
 }
 deny('Método não permitido.',405);
}


