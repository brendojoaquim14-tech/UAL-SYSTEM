import {insertDose} from './product-families.mjs';
import {unitKey} from './stock.mjs';
// Internal warehouse suggestions, not a change to the fiscal classification.
export function productFamily(r){
 if(r.family_name?.trim())return r.family_name.trim();
 if(r.kind==='servico')return 'Serviços';
 const n=String(r.ncm||'');
 if(!/^\d{8}$/.test(n)||n==='00000000')return 'A classificar';
 if(n.startsWith('3808'))return 'Defensivos e afins';
 return ({'08':'Frutas','31':'Fertilizantes','39':'Plásticos e conexões','40':'Borrachas','48':'Papéis e etiquetas','61':'Vestuário','62':'Vestuário','65':'Chapéus e toucas','73':'Artigos de ferro e aço','74':'Artigos de cobre','83':'Artigos de metais','84':'Máquinas, peças e equipamentos','85':'Materiais elétricos','87':'Veículos e peças'})[n.slice(0,2)]||'NCM '+n.slice(0,2);
}
export async function prepareFiscalStock(c,p,user){
 if(p.stock_product_id||p.kind!=='produto')return p.stock_product_id;
 const data=Array(19).fill('');data[0]=p.name;data[5]=unitKey(p.unit);data[17]='Em análise';data[18]='Estoque fiscal '+p.issuer+' / '+p.source_code;
 // Same NCM or description must never merge two distinct supplier products.
 const created=await insertDose(c,data,user.name,null,true);
 await c.query('INSERT INTO stock_products(product_id,unit) VALUES($1,$2)',[created.id,unitKey(p.unit)]);
 await c.query('UPDATE fiscal_products SET stock_product_id=$1,version=version+1 WHERE id=$2',[created.id,p.id]);
 await c.query('INSERT INTO audit(actor,action,entity,record,current) VALUES($1,$2,$3,$4,$5)',[user.name,'Preparação de estoque','Produtos fiscais',p.id,JSON.stringify({productId:created.id,openingBalance:0})]);
 return created.id;
}
