import {can,deny} from './access.mjs';
import {applicationQuantity} from './stock.mjs';
const stockQuery=`SELECT p.id,p.data,s.unit,s.counted_at,COALESCE(s.version,0) AS version,COALESCE((SELECT sum(m.quantity) FROM stock_moves m WHERE m.product_id=p.id),0)::text AS balance FROM products p LEFT JOIN stock_products s ON s.product_id=p.id ORDER BY p.id`;
export async function stockApi({action,req,db,me,b,post,out,q}){
 if(!['stock','stock-moves','stock-use','invoice-product','planning'].includes(action))return null;
 const permission=action==='invoice-product'?'invoices.write':action==='planning'?'planning.view':'stock.'+(post?'write':'view');if(!can(me,permission))deny('Seu perfil não permite esta operação.',403);
 if(action==='invoice-product'&&post)return out(await db.productFromInvoice(b,me.id));
 if(action==='stock-use'&&post)return out(await db.consumeStock(b,me.id));
 if(action==='stock'){
  if(post)return out(await db.countStock(b,me.id));
  return out((await q(stockQuery).all()).results.map(p=>({...p,data:JSON.parse(p.data)})));
 }
 const params=new URL(req.url).searchParams;
 if(action==='stock-moves'&&!post){const id=Number(params.get('product')),page=Math.max(0,Math.min(100000,Math.floor(Number(params.get('page'))||0)));if(!Number.isSafeInteger(id))deny('Produto inválido.');const total=(await q('SELECT count(*)::integer AS total FROM stock_moves WHERE product_id=?',id).first()).total;return out({total,page,rows:(await q('SELECT id,quantity::text,unit,kind,actor,at,notes,invoice_id,app_id FROM stock_moves WHERE product_id=? ORDER BY id DESC LIMIT 50 OFFSET ?',id,page*50).all()).results});}
 if(action==='planning'&&!post){
  const weeks=Math.max(1,Math.min(52,Math.floor(Number(params.get('weeks'))||12))),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()),first=new Date(today+'T00:00:00Z');first.setUTCDate(first.getUTCDate()-((first.getUTCDay()+6)%7));
  const dates=Array.from({length:weeks},(_,i)=>new Date(first.getTime()+i*7*86400000).toISOString().slice(0,10)),end=new Date(first.getTime()+weeks*7*86400000).toISOString().slice(0,10);
  const products=(await q(stockQuery).all()).results.map(p=>({...p,data:JSON.parse(p.data)})),areas=(await q('SELECT id,data FROM areas').all()).results.map(a=>({...a,data:JSON.parse(a.data)}));
  const apps=(await q("SELECT a.* FROM apps a WHERE data::jsonb->>0>=? AND data::jsonb->>0<? AND COALESCE(data::jsonb->>6,'')<>'Não realizado' AND NOT EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=a.id AND u.active=true)",dates[0],end).all()).results;
  const required=new Map(),warnings=[];
  for(const app of apps){const d=JSON.parse(app.data),p=products.find(p=>p.id===Number(d[2])),area=areas.find(a=>a.id===Number(d[1]));if(!p){warnings.push({appId:app.id,date:d[0],reason:'Produto não encontrado'});continue}
   const result=applicationQuantity(app,area?.data,p.unit);if(result.error){warnings.push({appId:app.id,date:d[0],product:p.data[0],reason:result.error});continue}
   const week=Math.floor((Date.parse(d[0])-first.getTime())/(7*86400000)),key=p.id+':'+week;required.set(key,(required.get(key)||0)+result.quantity);
  }
  const rows=[];for(const p of products){if(!dates.some((_,i)=>required.has(p.id+':'+i)))continue;let balance=Number(p.balance);for(let i=0;i<weeks;i++){const need=required.get(p.id+':'+i)||0,opening=balance,shortage=Math.max(0,need-Math.max(0,opening));balance-=need;rows.push({productId:p.id,product:p.data[0],unit:p.unit,week:dates[i],opening,need,shortage,projected:balance,counted:!!p.counted_at});}}
  return out({dates,rows,warnings,from:dates[0],to:end});
 }
 deny('Método não permitido.',405);
}
