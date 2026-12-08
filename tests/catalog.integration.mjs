import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setup} from './profiles-fixture.mjs';
import {initializeFamilies} from '../src/product-families.mjs';
import {seedReferenceMetric} from '../src/metric-seed.mjs';
import {matchMetricProduct,validateMetric} from '../src/metrics.mjs';
import {fixtureXml} from './operations-fixtures.mjs';

test('product families preserve identities, stock ledger and dosage links',async t=>{
 const f=await setup(),{query,db,request,cookies}=f,seed=JSON.parse(readFileSync(new URL('../data/seed.json',import.meta.url)));
 const call=(path,body,role='admin')=>request(path,{cookie:cookies[role],body}),json=async(path,body)=>{const r=await call(path,body);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
 await query('DELETE FROM products');
 for(let i=0;i<5;i++)await query('INSERT INTO products(id,data) VALUES($1,$2)',[i+1,JSON.stringify(seed.products[i])]);
 await query("INSERT INTO stock_products(product_id,unit,counted_at) VALUES(1,'L',now()),(2,'ml',now())");
 await query("INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,notes) VALUES(1,5,'L','Contagem','admin','Original'),(2,2000,'ml','Contagem','admin','Original')");
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
 await query('INSERT INTO apps(id,data,schedule) VALUES(1,$1,$2)',[JSON.stringify([today,'1','2','admin','','2027.1','Realizado']),JSON.stringify({dose:'1000',unit:'ml',areaHa:1})]);
 const consumed=(await query("INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,app_id,notes) VALUES(2,-500,'ml','Consumo fito','admin',1,'Original') RETURNING id")).rows[0];
 await query('INSERT INTO stock_usage(app_id,movement_id,active) VALUES(1,$1,true)',[consumed.id]);
 await query('DELETE FROM migrations WHERE id=5');await db.initialize();
 await t.test('migration groups same product and keeps a different name separate',async()=>{
  const rows=await json('products');assert.deepEqual(rows.map(p=>p.id),[1,2,3,4,5]);assert.deepEqual(rows.slice(0,4).map(p=>p.product_code),['0001.1','0001.2','0001.3','0001.4']);assert.equal(rows[4].family_id,5);assert.deepEqual(rows.map(p=>p.data),seed.products.slice(0,5));assert.equal((await json('apps'))[0].data[2],'2');
  const stock=await json('stock');assert.equal(stock.length,2);assert.equal(Number(stock[0].balance),6.5);assert.equal(stock[0].counted_at,null);assert.equal((await json('stock-moves?product=1')).total,3);
 });
 await t.test('historical consumption reversal uses root unit and leaves original ledger intact',async()=>{
  await json('stock-use',{appId:1,version:1,reverse:true,notes:'Conferência do consumo anterior'});assert.equal(Number((await json('stock'))[0].balance),7);
  const old=(await query('SELECT product_id,quantity,unit FROM stock_moves WHERE id=$1',[consumed.id])).rows[0];assert.equal(old.product_id,2);assert.equal(old.unit,'ml');assert.equal(Number(old.quantity),-500);
 });
 await t.test('new dose joins base and metrics keep distinct exact doses',async()=>{
  const data=[...seed.products[0]];data[4]=75;data[13]=750;data[18]='';
  const p=await json('products',{data,familyId:1});assert.equal(p.product_code,'0001.5');assert.equal((await json('stock')).length,2);
  const products=await json('products');assert.equal(matchMetricProduct({sourceProduct:'Disperse',sourceCode:'102348.3',dose100:'350',unit:'ml'},products),4);assert.equal(matchMetricProduct({sourceProduct:'Disperse',sourceCode:'102348.3',dose100:'75',unit:'ml'},products),6);
  assert.equal((await call('products',{data,familyId:1},'consulta')).status,403);
  const root=products[0];await json('product-family',{id:1,version:root.version,name:'Disperse UAL'});assert.ok((await json('products')).filter(p=>p.family_id===1).every(p=>p.data[0]==='Disperse UAL'));
  assert.equal((await call('product-family',{id:1,version:root.version,name:'Stale'})).status,409);
 });
 await t.test('count, invoice receipt, forecast and consumption all use shared product balance',async()=>{
  let root=(await json('stock'))[0];await json('stock',{productId:1,version:root.version,quantity:10,unit:'L',notes:'Contagem física do produto'});
  const inv=await json('invoice-import',{file:Buffer.from(fixtureXml()).toString('base64')});await json('invoice',{id:inv.id,version:1,confirm:true,mappings:{'1':4},conversions:{'1':{unit:'ml',factor:1000}},paymentPlan:[{number:'001',due:'2027-01-01',totalCents:12345}]});
  const detail=await json('invoice?id='+inv.id);assert.deepEqual(detail.stock_conversions['1'],{unit:'L',factor:1});assert.equal(detail.stockUnits[4],'L');
  assert.equal(Number((await json('stock'))[0].balance),20);const plan=await json('planning?weeks=2');assert.equal(plan.rows[0].productId,1);assert.equal(plan.rows[0].need,1);
  await json('stock-use',{appId:1,version:1,notes:'Conferido no campo'});assert.equal(Number((await json('stock'))[0].balance),19);
  await db.initialize();assert.equal(Number((await json('stock'))[0].balance),19);assert.equal((await json('products')).length,6);
 });
 }finally{await f.pg.close()}
});

test('reference metric populates L7-AB, preserves source dose and blocks missing DAP',async()=>{
 const f=await setup(),seed=JSON.parse(readFileSync(new URL('../data/seed.json',import.meta.url)));
 try{
 await f.query('DELETE FROM products');
 for(const [i,data]of seed.products.entries())await f.query('INSERT INTO products(id,data) VALUES($1,$2)',[i+1,JSON.stringify(data)]);
 await f.query('BEGIN');await initializeFamilies({query:f.query});await f.query('COMMIT');await f.query('DELETE FROM migrations WHERE id=6');await f.db.initialize();await f.db.initialize();
 const rows=(await f.query('SELECT * FROM metrics')).rows;assert.equal(rows.length,1);const m=rows[0];assert.equal(m.entries.length,170);assert.equal(m.entries.filter(e=>e.dap===null).length,44);assert.equal(m.active,true);assert.equal(m.name,'2027.1 base L7-AB');assert.equal(m.reference,'poda');assert.equal(m.parcel,'L7-AB');assert.ok(!JSON.stringify(m.entries).includes('#N/D'));
 const e=m.entries.find(e=>e.sourceProduct==='Disperse'&&e.dap===-14);assert.equal(e.productId,4);assert.equal(e.volume,'750');assert.equal(e.dose100,'350');assert.equal(e.dose,'2625');
 assert.doesNotThrow(()=>validateMetric(m));assert.doesNotThrow(()=>validateMetric({...m,active:true}));
 const r=await f.request('metric-generate',{cookie:f.cookies.admin,body:{metricId:m.id,version:1,areaId:1,cycle:'2027.1',responsible:'admin'}});assert.equal(r.status,400);
  const valid=await f.request('metric-generate',{cookie:f.cookies.admin,body:{metricId:m.id,version:m.version,areaId:1,cycle:'2027.1',selectedIds:[e.id]}});assert.equal(valid.status,200,await valid.clone().text());
 console.log('Reference pending links:',m.entries.filter(e=>!e.productId).map(e=>e.sourceProduct+' '+e.doseHa+'/'+e.dose100));
 }finally{await f.pg.close()}
});



test('reference rename and activation runs once without rewriting items or other templates',async()=>{
 const f=await setup();try{
  const entries=[{id:'source',dap:null,productId:1,unit:'ml',dose:'200',notes:'Original'}];
  const row=(await f.query("INSERT INTO metrics(name,reference,parcel,source,entries,active,actor) VALUES($1,'poda','L7-AB','Referência',$2,false,'Original') RETURNING id",['UAL · L7-AB · Anexo 05',JSON.stringify(entries)])).rows[0];
  const other=(await f.query("INSERT INTO metrics(name,reference,parcel,source,entries,active,actor) VALUES('Meu modelo','poda','L7-AB','Manual',$1,false,'Original') RETURNING id",[JSON.stringify(entries)])).rows[0];
  await f.query('DELETE FROM migrations WHERE id=10');await f.db.initialize();
  const saved=(await f.query('SELECT * FROM metrics WHERE id=$1',[row.id])).rows[0];assert.equal(saved.name,'2027.1 base L7-AB');assert.equal(saved.active,true);assert.deepEqual(saved.entries,entries);assert.equal(saved.version,2);
  assert.equal((await f.query('SELECT active FROM metrics WHERE id=$1',[other.id])).rows[0].active,false);
  await f.db.initialize();assert.deepEqual((await f.query('SELECT * FROM metrics WHERE id=$1',[row.id])).rows[0],saved);
 }finally{await f.pg.close()}
});
