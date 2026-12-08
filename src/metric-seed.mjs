import {readFileSync} from 'node:fs';
import {cataloguePrice} from './dose-calculations.mjs';
import {fold,originCode,matchMetricProduct} from './metrics.mjs';
import {insertDose} from './product-families.mjs';
export async function seedReferenceMetric(c){
 const reference=JSON.parse(readFileSync(new URL('../data/metric-l7-ab.json',import.meta.url),'utf8'));
 const products=(await c.query('SELECT id,data,family_id FROM products ORDER BY id')).rows.map(p=>({...p,data:JSON.parse(p.data)}));
 // Only use this reference in the UAL catalogue; never apply it to unrelated databases.
 if(!products.some(p=>originCode(p)==='102348.3'&&fold(p.data[0])==='disperse'))return;
 const entries=[];
 for(const [dap,volume,form,items] of reference.groups)for(const [sourceCode,sourceProduct,doseHa,dose100,notes='',situation='Obrigatório',sourceUnit=''] of items){
  const row={id:'ual-l7-ab-'+(entries.length+1),dap,sourceCode,sourceProduct,volume:String(volume),doseHa:String(doseHa),dose100:String(dose100),form,situation,notes,productId:null,unit:'',dose:''};
  row.productId=matchMetricProduct(row,products);
  // New dosage records come only from explicit values in the supplied reference.
  if(!row.productId){
   const base=products.find(p=>fold(p.data[0])===fold(sourceProduct)),unit=sourceUnit||base?.data[5];
   if(unit){const d=base?[...base.data]:Array(19).fill('');d[0]=sourceProduct;d[3]=doseHa;d[4]=dose100;d[5]=unit;d[7]=volume;d[13]=doseHa||Math.round(dose100*volume/100*1000000)/1000000;d[14]='';d[17]='Em análise';d[18]='Dose transcrita do anexo 05, parcela L7-AB. Conferir dados do produto. Código na imagem: '+(sourceCode||'não informado');const added=await insertDose(c,d,'Referência do anexo UAL',base?.family_id);products.push(added);row.productId=added.id;}
  }
  const p=products.find(p=>p.id===row.productId);
  if(p&&cataloguePrice(p.data)!=='')row.unitPrice=cataloguePrice(p.data);
  const unitSource=p||products.find(v=>fold(v.data[0])===fold(sourceProduct));
  row.unit=String(unitSource?.data[5]||'');row.dose=String(doseHa||Math.round(dose100*volume/100*1000000)/1000000);
  row.review=dap===null||!p;
  if(dap===null)row.notes=['DAP em branco na imagem: preencher antes de gerar o fito.',row.notes].filter(Boolean).join(' ');
  if(!p)row.notes=['Conferir vínculo com o produto/dose do cadastro.',row.notes].filter(Boolean).join(' ');
  entries.push(row);
 }
 const r=await c.query('INSERT INTO metrics(name,reference,source,parcel,entries,active,actor) VALUES($1,$2,$3,$4,$5,true,$6) RETURNING id',['2027.1 base L7-AB',reference.reference,reference.source,reference.parcel,JSON.stringify(entries),'Referência do anexo UAL']);
 await c.query('INSERT INTO audit(actor,action,entity,record,current) VALUES($1,$2,$3,$4,$5)',['Referência do anexo UAL','Inclusão','Métricas',r.rows[0].id,JSON.stringify({source:reference.source,parcel:reference.parcel,entries:entries.length,active:true})]);
}


export async function activateReferenceMetric(c){
 const rows=(await c.query("SELECT id,name,active FROM metrics WHERE name=$1 AND parcel='L7-AB' FOR UPDATE",['UAL · L7-AB · Anexo 05'])).rows;
 for(const old of rows){
  await c.query("UPDATE metrics SET name=$1,active=true,version=version+1,updated_at=now(),actor=$2 WHERE id=$3",['2027.1 base L7-AB','Atualização da métrica base',old.id]);
  await c.query('INSERT INTO audit(actor,action,entity,record,previous,current) VALUES($1,$2,$3,$4,$5,$6)',['Atualização da métrica base','Alteração','Métricas',old.id,JSON.stringify({name:old.name,active:old.active}),JSON.stringify({name:'2027.1 base L7-AB',active:true})]);
 }
}

