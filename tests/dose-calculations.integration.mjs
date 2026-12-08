import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('sequential family codes and server-side recalculation preserve application history',async()=>{
 const f=await setup();
 const call=(p,b)=>f.request(p,{cookie:f.cookies.admin,body:b});
 const json=async(p,b)=>{const r=await call(p,b);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  const data=Array(19).fill('');Object.assign(data,{0:'Produto',3:0,4:350,5:'ml',7:500,12:65.79,13:999,14:999});
  let dose=await json('products',{data,familyId:1});assert.equal(dose.product_code,'0001.2');assert.equal(dose.data[13],1750);
  const parent=await json('products',{data:[...data.slice(0,0),'Outro produto',...data.slice(1)]});assert.equal(parent.family_number,2);assert.equal(parent.product_code,'0002.1');assert.equal(parent.id,3);
  dose=await json('products',{data,familyId:1});assert.equal(dose.product_code,'0001.3');
  const next=await json('products',{data:['Terceiro produto',...data.slice(1)]});assert.equal(next.family_number,3);assert.equal(next.id,5);
  const m={name:'Conferência',reference:'poda',source:'teste',parcel:'1-A',active:true,entries:[{id:'line1',dap:-14,productId:2,sourceProduct:'Produto',unit:'ml',volume:'750',doseHa:'0',dose100:'350',dose:'999',unitPrice:'65.79'}]};
  const saved=await json('metrics',m);let metric=(await json('metrics')).find(r=>r.id===saved.id);assert.equal(metric.entries[0].dose,'2625');
  const pruning=(await json('prunings')).find(p=>p.data[0]==='1'&&p.data[1]==='2027.1');await json('prunings',{id:pruning?.id,version:pruning?.version,data:['1','2027.1','2026-12-12']});
  await json('metric-generate',{metricId:metric.id,version:metric.version,areaId:1,cycle:'2027.1',responsible:'admin'});
  const app=(await json('apps'))[0];assert.equal(app.data[0],'2026-11-28');assert.equal(app.schedule.dose,'2625');assert.equal(app.schedule.costHa,172.69875);
  metric.entries[0].volume='500';metric.entries[0].dose='2625';await json('metrics',metric);metric=(await json('metrics')).find(r=>r.id===metric.id);assert.equal(metric.entries[0].dose,'1750');assert.deepEqual((await json('apps'))[0].schedule,app.schedule);
  const codes=(await json('products')).map(r=>[r.id,r.product_code]);await f.db.initialize();assert.deepEqual((await json('products')).map(r=>[r.id,r.product_code]),codes);
  metric.entries[0].dose='999';await f.query('UPDATE metrics SET entries=$1 WHERE id=$2',[JSON.stringify(metric.entries),metric.id]);
  const rejected=await call('metric-generate',{metricId:metric.id,version:metric.version,areaId:1,cycle:'2027.1',responsible:'admin'});assert.equal(rejected.status,400);assert.match(await rejected.text(),/recalculadas/);
  assert.equal((await f.request('metrics',{cookie:f.cookies.consulta,body:m})).status,403);
 }finally{await f.pg.close();}
});
