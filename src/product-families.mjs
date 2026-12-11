import {calculateProduct} from './dose-calculations.mjs';
import {deny,can} from './access.mjs';
export const normalizeProduct=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
export const productCode=p=>String(p.family_number||p.family_id||p.id).padStart(4,'0')+'.'+(p.dose_number||1);
export async function initializeFamilyNumbers(c){
 await c.query('LOCK TABLE products IN EXCLUSIVE MODE');
 await c.query(`WITH missing AS (SELECT id,ROW_NUMBER() OVER(ORDER BY id)+(SELECT COALESCE(MAX(family_number),0) FROM products) AS number FROM products WHERE family_id=id AND family_number IS NULL) UPDATE products p SET family_number=missing.number FROM missing WHERE p.id=missing.id`);
}
export async function initializeFamilies(c){
 const rows=(await c.query('SELECT id,data,family_id,dose_number FROM products ORDER BY id')).rows;
 const groups=new Map();
 for(const r of rows){const d=JSON.parse(r.data),key=normalizeProduct(d[0]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push({...r,data:d});}
 for(const variants of groups.values()){
  const compositions=[...new Set(variants.map(p=>normalizeProduct(p.data[8])).filter(Boolean))];
  const compatible=new Map();for(const p of variants){const key=compositions.length<=1?'':normalizeProduct(p.data[8])||'unknown-'+p.id;if(!compatible.has(key))compatible.set(key,[]);compatible.get(key).push(p);}
  for(const members of compatible.values()){
   const existing=members.find(p=>p.family_id),root=existing?.family_id||members[0].id;let number=Math.max(0,...members.map(p=>p.dose_number||0));
   for(const p of members)if(!p.family_id)await c.query("UPDATE products SET family_id=$1,dose_number=$2,actor='Organização de produtos e doses' WHERE id=$3",[root,++number,p.id]);
  }
 }
 // Unit and ledger history remain untouched. The base holds the common balance.
 for(const root of rows.filter(r=>!r.family_id||r.family_id===r.id)){
  const family=(await c.query('SELECT id FROM products WHERE family_id=$1',[root.id])).rows;if(!family.length)continue;
  const settings=(await c.query('SELECT s.* FROM stock_products s JOIN products p ON p.id=s.product_id WHERE p.family_id=$1 ORDER BY s.product_id',[root.id])).rows;
  if(settings.length){const chosen=settings.find(s=>s.product_id===root.id)||settings[0];await c.query('INSERT INTO stock_products(product_id,unit,counted_at,version) VALUES($1,$2,$3,$4) ON CONFLICT(product_id) DO NOTHING',[root.id,chosen.unit,settings.length===1?chosen.counted_at:null,chosen.version]);if(settings.length>1)await c.query('UPDATE stock_products SET counted_at=NULL,version=version+1 WHERE product_id=$1',[root.id]);}
 }
 await initializeFamilyNumbers(c);
}
export async function familyId(c,id){const r=(await c.query('SELECT COALESCE(family_id,id) AS id FROM products WHERE id=$1',[id])).rows[0];if(!r)deny('Produto inexistente.');return r.id;}
export async function insertDose(c,data,actor,parentId,separate=false){
 if(parentId!==undefined&&parentId!==null&&(!Number.isSafeInteger(parentId)||parentId<1))deny('Selecione um produto principal válido.');
 await c.query('LOCK TABLE products IN EXCLUSIVE MODE');
 const id=(await c.query('SELECT COALESCE(max(id),0)+1 AS id FROM products')).rows[0].id;if(id>1000)deny('Limite de 1000 registros de doses atingido.');
 let root;
 if(parentId){root=(await c.query('SELECT * FROM products WHERE id=$1 AND family_id=id',[parentId])).rows[0];if(!root)deny('Selecione um produto principal.');data[0]=JSON.parse(root.data)[0];}
 else if(!separate){const existing=(await c.query('SELECT * FROM products WHERE family_id=id ORDER BY id')).rows;root=existing.find(p=>normalizeProduct(JSON.parse(p.data)[0])===normalizeProduct(data[0])&&(!data[8]||!JSON.parse(p.data)[8]||normalizeProduct(JSON.parse(p.data)[8])===normalizeProduct(data[8])));}
 const rootId=root?.id||id,number=root?Number((await c.query('SELECT max(dose_number) AS n FROM products WHERE family_id=$1',[rootId])).rows[0].n)+1:1;
 const familyNumber=root?.family_number||Number((await c.query('SELECT COALESCE(MAX(family_number),0)+1 AS n FROM products')).rows[0].n);
 await c.query('INSERT INTO products(id,data,actor,family_id,dose_number,family_number) VALUES($1,$2,$3,$4,$5,$6)',[id,JSON.stringify(data),actor,rootId,number,root?null:familyNumber]);
 return {id,data,family_id:rootId,family_number:familyNumber,dose_number:number,product_code:productCode({id,family_number:familyNumber,dose_number:number})};
}
export function createProductStore(transaction){return {
 async saveProduct(b,uid){return transaction(async c=>{
  const u=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[uid])).rows[0];if(!u?.active||!can(u,'products.write'))deny('Seu perfil não permite alterar produtos.',403);
  const calculated=calculateProduct(b.data);
  if(!b.id)return insertDose(c,calculated,u.name,b.familyId);
  const old=(await c.query('SELECT * FROM products WHERE id=$1 FOR UPDATE',[b.id])).rows[0];if(!old||old.version!==b.version)deny('Produto alterado em outra sessão. Reabra o cadastro.',409);
  const name=JSON.parse((await c.query('SELECT data FROM products WHERE id=$1',[old.family_id])).rows[0].data)[0];if(b.data[0]!==name)deny('Altere o nome pelo produto principal para manter todas as doses vinculadas.');
  await c.query('UPDATE products SET data=$1,actor=$2,version=version+1 WHERE id=$3',[JSON.stringify(calculated),u.name,b.id]);return {id:b.id};
 })},
 async renameFamily(b,uid){return transaction(async c=>{
  const u=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[uid])).rows[0];if(!u?.active||!can(u,'products.write'))deny('Seu perfil não permite alterar produtos.',403);
  if(typeof b.name!=='string'||!b.name.trim()||b.name.length>300)deny('Informe o nome do produto.');
  const root=(await c.query('SELECT * FROM products WHERE id=$1 AND family_id=id FOR UPDATE',[b.id])).rows[0];if(!root||root.version!==b.version)deny('Produto alterado. Reabra o cadastro.',409);
  const rows=(await c.query('SELECT * FROM products WHERE family_id=$1 ORDER BY id FOR UPDATE',[b.id])).rows;
  for(const r of rows){const d=JSON.parse(r.data);d[0]=b.name.trim();await c.query('UPDATE products SET data=$1,actor=$2,version=version+1 WHERE id=$3',[JSON.stringify(d),u.name,r.id]);}return {ok:true};
 })}
};}

