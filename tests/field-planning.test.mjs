import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {excelWeek,mechanicalQuantity,purchaseSummary,isMechanicalForm} from '../src/field-calculations.mjs';
import {setup} from './profiles-fixture.mjs';
test('tractor rule uses confirmed forms, tolerates accents and excludes PET and fertigation',()=>{
 for(const f of ['MÃOZINHA ETHREL','mãozinha-1ª OBRIGATÓRIA','ETHREL','etherl','PRO GIBB_0','progibb 2','EXTRA PEGAMENTO','Extras'])assert.equal(isMechanicalForm(f),true,f);
 for(const f of ['',null,'HERBICIDA','BANDEJÃO-DORMEX','GARrafa PET','Fertirrigações','EXTRA FERTIRRIGAÇÃO','EXTRA GARRAFAS','PRO GIBB PET','Obrigatório'])assert.equal(isMechanicalForm(f),false,f);
});
test('15 actual Excel daily-order quantities and water volumes reconcile',()=>{
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/mechanical-excel.json',import.meta.url)));
 assert.equal(fixture.rows.length,15);for(const r of fixture.rows){const c=mechanicalQuantity(r.entry,r.settings);assert.equal(c.error,null,r.cell);assert.ok(Math.abs(c.quantity-r.expectedQuantity)<.000001,r.cell+' quantity');assert.ok(Math.abs(c.water-r.expectedWater)<.000001,r.cell+' water');}
});
test('nozzles, herbicide and Gibb exceptions do not silently understate quantities',()=>{
 const e={dose:'500',areaHa:2,volume:'750',unit:'ml',form:'MÃOZINHA',productName:'Produto'};
 assert.equal(mechanicalQuantity(e).quantity,null);assert.equal(mechanicalQuantity(e,{operations:2,nozzles:10}).quantity,250);
 assert.equal(mechanicalQuantity({...e,productName:'Pro Gibb'},{operations:2,nozzles:10}).quantity,500);
 assert.equal(mechanicalQuantity({...e,form:'HERBICIDA'},{operations:2,nozzles:10}).quantity,500);
 assert.equal(mechanicalQuantity({...e,form:'TRATORIZADO'},{operations:1,nozzles:20}).quantity,1000);
 assert.equal(mechanicalQuantity({...e,areaHa:null}).quantity,null);
 assert.equal(excelWeek('2027-01-01'),'1/2027');assert.equal(excelWeek('2027-01-03'),'2/2027');assert.equal(excelWeek('2026-09-28'),'40/2026');
});
test('selected weeks use stock only once; negative and unknown balances stay explicit',()=>{
 const products=[{id:1,code:'0001',data:['Produto'],planningUnit:'L',unit:'L',balance:5,counted_at:'2026-01-01'}];
 const requirements=[{productId:1,quantity:4,week:'1/2027',cycle:'2027.1',parcel:'L1-A'},{productId:1,quantity:6,week:'2/2027',cycle:'2027.1',parcel:'L1-B'}];
 let r=purchaseSummary(requirements,products,['1/2027','2/2027'])[0];assert.equal(r.need,10);assert.equal(r.buy,5);assert.equal(r.projected,-5);assert.equal(r.matrices.length,2);
 assert.equal(purchaseSummary(requirements,products,['2/2027'])[0].buy,1);
 assert.equal(purchaseSummary(requirements,[{...products[0],balance:-2}],['2/2027'])[0].buy,8);
 assert.equal(purchaseSummary(requirements,[{...products[0],unit:null}],['2/2027'])[0].buy,null);
 assert.equal(purchaseSummary([{...requirements[0],quantity:null}],products,['1/2027'])[0].buy,null);
});
test('daily orders and purchases preserve snapshots, permissions, pending demand and concurrency',async()=>{
 const f=await setup();const call=(p,b,role='admin')=>f.request(p,{body:b,cookie:f.cookies[role]}),ok=async(p,b)=>{const r=await call(p,b);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  const m=await ok('metrics',{name:'Trator',active:true,reference:'poda',source:'Teste',parcel:'L1-A',entries:[{id:'a',dap:0,productId:1,unit:'ml',volume:'500',doseHa:'1000',dose100:'0',form:'MÃOZINHA',productName:'Produto'}]});
  const plan=await ok('schedules',{metricId:m.id,version:1,areaId:1,cycle:'2027.1'}),before=await ok('schedule?id='+plan.id),app=before.apps[0];
  const url='mechanical?from=2026-11-30&to=2026-12-06&cycle=2027.1';let row=(await ok(url)).rows[0];assert.equal(row.code,'0001.1');assert.equal(row.calculation.quantity,null);
  await f.query("UPDATE apps SET schedule=jsonb_set(schedule,'{form}','\"Fertirrigação\"'::jsonb) WHERE id=$1",[app.id]);assert.equal((await ok(url)).rows.length,0);
  await f.query("UPDATE apps SET schedule=jsonb_set(schedule,'{form}','\"MÃOZINHA\"'::jsonb) WHERE id=$1",[app.id]);assert.deepEqual((await ok(url)).forms,['MÃOZINHA']);
  const settings={operations:2,nozzles:10,tractor:'Trator 1',implement:'Arbus',pressure:'8',nozzleType:'Amarelo',operator:'Operador',gear:'4',bar:''};
  const body={appId:app.id,appVersion:app.version,version:0,settings};assert.equal((await call('mechanical-settings',body,'consulta')).status,403);
  let saved=await ok('mechanical-settings',body);assert.equal(saved.calculation.quantity,250);assert.equal(saved.calculation.water,250);
  assert.equal((await call('mechanical-settings',body)).status,409);assert.equal((await call('mechanical-settings',{...body,version:1,settings:{...settings,nozzles:0}})).status,400);
  assert.equal((await call('mechanical?from=2026-02-30&to=2026-03-01')).status,400);
  assert.equal((await ok(url+'&areaId=2')).rows.length,0);assert.equal((await ok(url.replace('2027.1','2027.2'))).rows.length,0);
  await ok('schedule-status',{appId:app.id,scheduleId:plan.id,version:app.version,realization:'Não realizado'});
  let demand=await ok('purchase-planning?cycle=2027.1');assert.equal(demand.requirements.length,1);assert.equal(demand.requirements[0].quantity,1);assert.equal(demand.requirements[0].week,'49/2026');assert.equal(demand.products[0].unit,null);
  assert.equal((await call('purchase-planning',undefined,'consulta')).status,403);
  await ok('stock',{productId:1,version:0,unit:'L',quantity:5,notes:'Inicial'});demand=await ok('purchase-planning');assert.equal(demand.products[0].balance,'5.000000');
  await f.query('INSERT INTO stock_moves(product_id,quantity,unit,kind,actor,app_id) VALUES(1,-1,\'L\',\'Consumo fito\',\'admin\',$1)',[app.id]);
  await f.query('INSERT INTO stock_usage(app_id,movement_id,active) VALUES($1,(SELECT max(id) FROM stock_moves),true)',[app.id]);
  assert.equal((await ok('purchase-planning')).requirements.length,0);
  assert.equal((await call('mechanical-settings',{...body,appVersion:2,version:1,settings:{...settings,operations:1}})).status,400);
  await f.db.initialize();assert.equal((await ok(url)).rows[0].settings.tractor,'Trator 1');assert.deepEqual((await ok('schedule?id='+plan.id)).snapshot,before.snapshot);assert.equal((await ok('metrics'))[0].entries[0].dose,'1000');
 }finally{await f.pg.close()}
});
