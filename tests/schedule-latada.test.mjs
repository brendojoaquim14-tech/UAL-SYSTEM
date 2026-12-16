import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('application filters group valves by latada and narrow to the selected area',async()=>{
 const f=await setup();
 try {
  const get=async path=>{
   const response=await f.request(path,{cookie:f.cookies.admin});
   assert.equal(response.status,200,await response.clone().text());
   return response.json();
  };
  for(const [id,latada,valve] of [[71,'7','A'],[72,'7','B'],[81,'8','A']]){
   await f.query('INSERT INTO areas(id,data) VALUES($1,$2)',[id,JSON.stringify([latada,valve,1.02,'Uva','2026-12-01'])]);
   const schedule=await f.query("INSERT INTO schedules(work_year,area_id,cycle,snapshot,created_by) VALUES(2027,$1,'2027.1','{}','teste') RETURNING id",[id]);
   await f.query("INSERT INTO apps(id,data,schedule_id,schedule) VALUES($1,$2,$3,'{}')",[id,JSON.stringify(['2027-01-04',String(id),'1','','','2027.1','Realizado']),schedule.rows[0].id]);
  }
  const {areas}=await get('schedule-filters');
  assert.deepEqual(areas.filter(a=>a.latada==='7').map(a=>[a.valve,a.hectares,a.variety]),[['A',1.02,'Uva'],['B',1.02,'Uva']]);
  const ids=async query=>(await get('schedule-applications?'+query)).rows.map(r=>r.id);
  assert.deepEqual(await ids('latada=7'),[71,72]);
  assert.deepEqual(await ids('latada=7&areaId=72'),[72]);
  assert.deepEqual(await ids('latada=8&areaId=72'),[]);
  assert.deepEqual(await ids('areaId=81'),[81]);
 }finally{await f.pg.close()}
});
