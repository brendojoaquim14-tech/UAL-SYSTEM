import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('saved schedules freeze choices and data, with independent audited actual doses and realization',async()=>{
 const f=await setup();const call=(p,b,who='admin')=>f.request(p,{cookie:f.cookies[who],body:b});const ok=async(p,b,who)=>{const r=await call(p,b,who);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  const metric={name:'Padrão',reference:'poda',active:true,source:'Planilha',parcel:'L7-AB',entries:[-14,0,7].map((dap,i)=>({id:'row'+i,dap,productId:1,sourceProduct:'Produto',sourceCode:'001',group:'Grupo manual',unit:'ml',doseHa:'0',dose100:'30',volume:'750',dose:'225',unitPrice:'47',notes:'Condição '+i}))};
  assert.equal((await call('metrics',{...metric,reference:'colheita'})).status,400);
  assert.equal((await call('metrics',{...metric,entries:metric.entries.map(e=>({...e,group:123}))})).status,400);
  const m=await ok('metrics',metric);
  const body={metricId:m.id,version:1,workYear:2027,areaId:1,cycle:'2027.1',responsible:'Nome enviado para forjar autoria',baseDate:'2026-11-30',selectedIds:['row0','row2']};
  assert.equal((await call('schedules',{...body,selectedIds:[]})).status,400);
  assert.equal((await call('schedules',{...body,selectedIds:['row0','fake']})).status,400);
  assert.equal((await call('schedules',{...body,selectedIds:['row0','row0']})).status,400);
  assert.equal((await call('schedules',{...body,workYear:2029})).status,400);
  assert.equal((await call('schedules',{...body,baseDate:'2026-12-01'})).status,409);
  assert.equal((await call('schedules',body,'consulta')).status,403);
  const saved=await ok('schedules',body);assert.equal(saved.count,2);
  const before=await ok('schedule?id='+saved.id);assert.equal(before.snapshot.entries.length,3);assert.deepEqual(before.snapshot.entries.map(e=>e.selected),[true,false,true]);
  assert.equal(before.snapshot.responsible,'admin');assert.equal(before.created_by,'admin');assert.ok(before.snapshot.createdById);assert.ok(before.apps.every(a=>a.data[3]==='admin'));assert.equal(before.apps.length,2);assert.equal(before.apps[0].data[0],'2026-11-16');assert.equal(before.snapshot.entries[0].dose,'225');assert.equal(before.snapshot.entries[0].costHa,10.575);assert.equal(before.snapshot.entries[0].productCode,'0001.1');assert.equal(before.snapshot.entries[0].group,'Grupo manual');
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
  const dose={scheduleId:saved.id,appId:tracked.apps[0].id,version:2,doseHa:'0',dose100:'50',volume:'500',unitPrice:'47'};
  assert.equal((await call('schedule-dose',dose,'consulta')).status,403);
  assert.equal((await call('schedule-dose',{...dose,scheduleId:999})).status,404);
  assert.equal((await call('schedule-dose',{...dose,volume:'-2'})).status,400);
  const changed=await ok('schedule-dose',{...dose,dose:'999999',areaHa:100});
  assert.equal(changed.calculation.dose,250);assert.equal(changed.calculation.stockQuantity,0.25);assert.equal(changed.calculation.costHa,11.75);
  assert.equal((await call('schedule-dose',dose)).status,409);
  const actual=await ok('schedule?id='+saved.id);assert.deepEqual(actual.snapshot,before.snapshot);assert.equal(actual.apps[0].schedule.dose,'250');assert.equal(actual.apps[1].schedule.dose,'225');
  assert.equal((await ok('metrics')).find(x=>x.id===m.id).entries[0].volume,'500');
  assert.ok((await f.query("SELECT id FROM audit WHERE action='Ajuste de dose'")).rows.length);
  await ok('stock',{productId:1,version:0,unit:'L',quantity:5,notes:'Contagem'});
  await ok('schedule-status',{scheduleId:saved.id,appId:actual.apps[0].id,version:3,realization:'Realizado'});
  const consumption=await ok('stock-use',{appId:actual.apps[0].id,version:4,notes:'Conferido'});assert.equal(consumption.quantity,0.25);
  assert.equal((await call('schedule-dose',{...dose,version:4})).status,400);
  await ok('stock-use',{appId:actual.apps[0].id,version:4,reverse:true,notes:'Rever dose'});
  await ok('schedule-dose',{...dose,version:4,doseHa:'100',dose100:'30'});
  assert.equal((await ok('schedule?id='+saved.id)).apps[0].schedule.dose,'250'); // 100 + 30 × 500 / 100
  const filters=await ok('schedule-filters');assert.ok(filters.prunings.some(p=>p.date==='2026-11-30'));assert.ok(filters.prunings.some(p=>p.date==='2027-02-01'));
  assert.equal((await ok('schedules?cycle=2027.1&areaId=1&pruningDate=2026-11-30')).total,1);
  for(const query of ['cycle=2027.2','areaId=2','pruningDate=2027-02-01'])assert.equal((await ok('schedules?'+query)).total,0);
  // Every matching row is returned, independent of the old page parameter.
  for(let i=0;i<55;i++)await f.query("INSERT INTO schedules(work_year,area_id,cycle,snapshot,created_by) VALUES(2027,1,'2027.1',$1,'Teste')",[JSON.stringify(before.snapshot)]);
  assert.equal((await ok('schedules?cycle=2027.1&page=10')).rows.length,56);
  // Revocation is enforced on reads, search and detail too.
  await f.query("UPDATE profiles SET permissions='[]'::jsonb WHERE id=(SELECT profile_id FROM users WHERE name='consulta')");
  for(const path of ['schedules','schedule?id='+saved.id,'schedule-options','schedule-filters'])assert.equal((await call(path,undefined,'consulta')).status,403);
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

test('draft DAP and dose adjustments are validated, calculated and saved independently from the template',async()=>{
 const f=await setup(),call=(p,b)=>f.request(p,{cookie:f.cookies.admin,body:b}),ok=async(p,b)=>{const res=await call(p,b);assert.equal(res.status,200,await res.clone().text());return res.json()};
 try{
  const source={name:'DAP pendente',reference:'poda',source:'Teste',parcel:'L7-AB',active:true,entries:[{id:'pending',dap:null,productId:1,unit:'ml',doseHa:'0',dose100:'30',volume:'750',dose:'225',unitPrice:'47'}]};
  const m=await ok('metrics',source),body={metricId:m.id,version:1,areaId:1,cycle:'2027.1',workYear:2027,baseDate:'2026-11-30',selectedIds:['pending']};
  assert.equal((await call('schedules',body)).status,400);
  for(const overrides of [[{id:'pending',dap:1.5}],[{id:'pending',dap:1461}],[{id:'pending',dap:-731}],[{id:'missing',dap:0}],[{id:'pending',dap:0},{id:'pending',dap:1}],[{id:'pending',dap:0,doseHa:'-1'}],[{id:'pending',dap:0,volume:'abc'}],[{id:'pending',dap:0,productId:999}],[{id:'pending',dap:0,dose:'9999'}],[{id:'pending',dap:0,date:'2020-01-01'}]])assert.equal((await call('schedules',{...body,overrides})).status,400,JSON.stringify(overrides));
  const overrides=[{id:'pending',dap:-14,doseHa:'0',dose100:'50',volume:'500',unitPrice:'47'}];
  assert.equal((await call('schedules',{...body,version:2,overrides})).status,409);
  const saved=await ok('schedules',{...body,overrides}),detail=await ok('schedule?id='+saved.id),entry=detail.snapshot.entries[0];
  assert.equal(entry.dap,-14);assert.equal(entry.date,'2026-11-16');assert.equal(entry.dose,'250');assert.equal(entry.costHa,11.75);assert.equal(detail.apps[0].schedule.dose,'250');assert.equal(detail.snapshot.metricEntries[0].dap,null);assert.equal(detail.snapshot.metricEntries[0].dose,'225');
  const unchanged=(await ok('metrics')).find(x=>x.id===m.id);assert.equal(unchanged.version,1);assert.deepEqual(unchanged.entries,source.entries);
  await ok('stock',{productId:1,version:0,unit:'L',quantity:5,notes:'Contagem'});assert.equal((await ok('stock-use',{appId:detail.apps[0].id,version:1,notes:'Dose ajustada'})).quantity,0.25);
  await f.query("INSERT INTO prunings(id,data,actor) SELECT COALESCE(MAX(id),0)+1,$1,'Teste' FROM prunings",[JSON.stringify(['1','2027.2','2027-05-01'])]);
  const next=await ok('schedules',{...body,cycle:'2027.2',baseDate:'2027-05-01',overrides:[{id:'pending',dap:0,doseHa:'100',dose100:'50',volume:'500'}]});assert.equal((await ok('schedule?id='+next.id)).snapshot.entries[0].dose,'350');assert.equal((await ok('schedule?id='+saved.id)).snapshot.entries[0].dose,'250');
 }finally{await f.pg.close()}
});


test('inline application save is atomic, recalculates doses and protects history and stock',async()=>{
 const f=await setup(),call=(p,b,who='admin')=>f.request(p,{cookie:f.cookies[who],body:b}),ok=async(p,b,who)=>{const r=await call(p,b,who);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  const m=await ok('metrics',{name:'Padrão',reference:'poda',active:true,source:'Teste',parcel:'L1-A',entries:[{id:'row',dap:0,productId:1,unit:'ml',doseHa:'0',dose100:'30',volume:'750',dose:'225',unitPrice:'47',notes:''}]});
  const plan=await ok('schedules',{metricId:m.id,version:1,areaId:1,workYear:2027,cycle:'2027.1',selectedIds:['row']});
  const before=await ok('schedule?id='+plan.id),app=before.apps[0],body={scheduleId:plan.id,appId:app.id,version:app.version,volume:'500',doseHa:'0',dose100:'50',unitPrice:'47',notes:'Conferido',realization:'Não realizado'};
  assert.equal((await call('schedule-application',body,'consulta')).status,403);
  assert.equal((await call('schedule-application',{...body,productId:9})).status,400);
  assert.equal((await call('schedule-application',{...body,scheduleId:999})).status,404);
  for(const invalid of [{dose100:'-2'},{realization:'Outro'},{notes:'x'.repeat(2001)},{volume:'abc'}])assert.equal((await call('schedule-application',{...body,...invalid})).status,400);
  assert.deepEqual((await ok('schedule?id='+plan.id)).apps,before.apps);
  const saved=await ok('schedule-application',body);assert.equal(saved.version,2);assert.equal(saved.entry.dose,'250');assert.equal(saved.entry.costHa,11.75);assert.equal(saved.calculation.stockQuantity,0.25);
  assert.equal((await call('schedule-application',body)).status,409);
  const after=await ok('schedule?id='+plan.id);assert.deepEqual(after.snapshot,before.snapshot);assert.equal(after.apps[0].data[4],'Conferido');assert.equal(after.apps[0].data[6],'Não realizado');
  assert.equal((await ok('metrics')).find(x=>x.id===m.id).entries[0].dose,'225');
  assert.equal((await ok('schedule-applications')).rows[0].entry.productCode,'0001.1');
  assert.equal((await ok('schedule-applications')).rows[0].entry.dose,'250');
  await ok('schedule-application',{...body,version:2,doseHa:'100',realization:'Realizado'});
  await ok('stock',{productId:1,version:0,unit:'L',quantity:5,notes:'Contagem'});
  const usage=await ok('stock-use',{appId:app.id,version:3,notes:'Conferido'});assert.equal(usage.quantity,0.35);
  assert.equal((await call('schedule-application',{...body,version:3})).status,400);
  assert.equal((await ok('schedule?id='+plan.id)).apps[0].data[6],'Realizado');
  const notes=await ok('schedule-application',{...body,version:3,doseHa:'100',realization:'Realizado',notes:'Só observação'});assert.equal(notes.version,4);
  assert.ok((await f.query("SELECT id FROM audit WHERE action='Alteração de aplicação'")).rows.length);
 }finally{await f.pg.close();}
});

