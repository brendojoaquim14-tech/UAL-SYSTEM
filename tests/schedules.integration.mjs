import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('saved schedules freeze choices and data, with audited realization only',async()=>{
 const f=await setup();const call=(p,b,who='admin')=>f.request(p,{cookie:f.cookies[who],body:b});const ok=async(p,b,who)=>{const r=await call(p,b,who);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  const metric={name:'Padrão',reference:'poda',active:true,source:'Planilha',parcel:'L7-AB',entries:[-14,0,7].map((dap,i)=>({id:'row'+i,dap,productId:1,sourceProduct:'Produto',sourceCode:'001',unit:'ml',doseHa:'0',dose100:'30',volume:'750',dose:'225',unitPrice:'47',notes:'Condição '+i}))};
  const m=await ok('metrics',metric);
  const body={metricId:m.id,version:1,workYear:2027,areaId:1,cycle:'2027.1',responsible:'Admin',baseDate:'2026-11-30',selectedIds:['row0','row2']};
  assert.equal((await call('schedules',{...body,selectedIds:[]})).status,400);
  assert.equal((await call('schedules',{...body,selectedIds:['row0','fake']})).status,400);
  assert.equal((await call('schedules',{...body,selectedIds:['row0','row0']})).status,400);
  assert.equal((await call('schedules',{...body,workYear:2029})).status,400);
  assert.equal((await call('schedules',{...body,baseDate:'2026-12-01'})).status,409);
  assert.equal((await call('schedules',body,'consulta')).status,403);
  const saved=await ok('schedules',body);assert.equal(saved.count,2);
  const before=await ok('schedule?id='+saved.id);assert.equal(before.snapshot.entries.length,3);assert.deepEqual(before.snapshot.entries.map(e=>e.selected),[true,false,true]);
  assert.equal(before.apps.length,2);assert.equal(before.apps[0].data[0],'2026-11-16');assert.equal(before.snapshot.entries[0].dose,'225');assert.equal(before.snapshot.entries[0].costHa,10.575);
  const list=await ok('schedules?year=2027&q=Padrão');assert.equal(list.total,1);assert.equal(list.rows[0].total,2);assert.equal(list.rows[0].done,2);assert.equal((await ok('schedules?year=2028')).total,0);
  assert.equal((await call('schedules',body)).status,409);
  // Future catalogue, template and pruning edits cannot change the saved plan.
  await ok('metrics',{...metric,id:m.id,version:1,name:'Novo nome',entries:metric.entries.map(e=>({...e,volume:'500'}))});
  const area=(await ok('areas'))[0];await f.query('UPDATE areas SET data=$1 WHERE id=1',[JSON.stringify(['99','B',9,'Outra variedade',''])]);
  const pruning=(await ok('prunings')).find(p=>p.data[0]==='1'&&p.data[1]==='2027.1');await ok('prunings',{id:pruning.id,version:pruning.version,data:['1','2027.1','2027-02-01']});
  const product=(await ok('products'))[0];product.data[0]='Outro nome';await f.query('UPDATE products SET data=$1 WHERE id=1',[JSON.stringify(product.data)]);
  const after=await ok('schedule?id='+saved.id);assert.deepEqual(after.snapshot,before.snapshot);assert.deepEqual(after.apps,before.apps);
  // Alternate application endpoint cannot bypass the frozen plan.
  for(const index of [0,1,2,3,4,5]){const data=[...before.apps[0].data];data[index]=index===0?'2026-12-01':index===1||index===2?'2':index===5?'2027.2':'Alterado';assert.notEqual((await call('apps',{id:before.apps[0].id,version:1,data})).status,200);}
  assert.equal((await call('schedule',{id:saved.id,snapshot:{}})).status,405);
  const status={scheduleId:saved.id,appId:before.apps[0].id,version:1,realization:'Não realizado'};
  assert.equal((await call('schedule-status',status,'consulta')).status,403);
  assert.equal((await call('schedule-status',{...status,scheduleId:999})).status,404);
  await ok('schedule-status',status);assert.equal((await call('schedule-status',status)).status,409);
  const tracked=await ok('schedule?id='+saved.id);assert.equal(tracked.apps[0].data[6],'Não realizado');assert.deepEqual(tracked.snapshot,before.snapshot);
  assert.equal((await ok('schedules')).rows[0].done,1);
  assert.ok((await f.query("SELECT id FROM audit WHERE entity='Programações fitossanitárias' AND action='Realização'")).rows.length);
  await f.db.initialize();assert.deepEqual((await ok('schedule?id='+saved.id)).snapshot,before.snapshot);
  // Revocation is enforced on reads, search and detail too.
  await f.query("UPDATE profiles SET permissions='[]'::jsonb WHERE id=(SELECT profile_id FROM users WHERE name='consulta')");
  for(const path of ['schedules','schedule?id='+saved.id,'schedule-options'])assert.equal((await call(path,undefined,'consulta')).status,403);
 }finally{await f.pg.close();}
});

test('existing generated applications migrate without changing their history',async()=>{
 const f=await setup();try{
  await f.query('DELETE FROM migrations WHERE id=8');
  const data=['2026-11-16','1','1','Original','Observação original','2027.1','Não realizado'];
  const snap={id:'legacy-line',dap:-14,unit:'ml',dose:'100',metricName:'Anterior',metricVersion:2,baseDate:'2026-11-30',areaHa:1};
  await f.query('INSERT INTO apps(id,data,actor,schedule,metric_line) VALUES(1,$1,$2,$3,$4)',[JSON.stringify(data),'Original',JSON.stringify(snap),'legacy-line']);
  await f.db.initialize();const apps=(await f.query('SELECT * FROM apps')).rows;assert.deepEqual(JSON.parse(apps[0].data),data);assert.deepEqual(apps[0].schedule,snap);assert.ok(apps[0].schedule_id);
  const s=(await f.query('SELECT * FROM schedules')).rows[0];assert.equal(s.snapshot.entries[0].selected,true);assert.equal(s.snapshot.legacy,true);
  await f.db.initialize();assert.equal((await f.query('SELECT * FROM schedules')).rows.length,1);
 }finally{await f.pg.close();}
});
