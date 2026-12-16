import test from 'node:test';
import ExcelJS from 'exceljs';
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
   const schedule=await f.query("INSERT INTO schedules(work_year,area_id,cycle,snapshot,created_by) VALUES(2027,$1,'2027.1',$2,'teste') RETURNING id",[id,JSON.stringify({areaData:[latada,valve,1.02,'Uva']})]);
   await f.query("INSERT INTO apps(id,data,schedule_id,schedule) VALUES($1,$2,$3,$4)",[id,JSON.stringify(['2027-01-04',String(id),'1','','','2027.1','Realizado']),schedule.rows[0].id,JSON.stringify({form:'Mãozinha',productName:'Produto',dose:1,unit:'L'})]);
  }
  const {areas}=await get('schedule-filters');
  assert.deepEqual(areas.filter(a=>a.latada==='7').map(a=>[a.valve,a.hectares,a.variety]),[['A',1.02,'Uva'],['B',1.02,'Uva']]);
  const ids=async query=>(await get('schedule-applications?'+query)).rows.map(r=>r.id);
  assert.deepEqual(await ids('latada=7'),[71,72]);
  assert.deepEqual(await ids('latada=7&areaId=72'),[72]);
  assert.deepEqual(await ids('latada=8&areaId=72'),[]);
  assert.deepEqual(await ids('areaId=81'),[81]);
  const week='from=2027-01-04&to=2027-01-10&cycle=2027.1&latada=7';
  assert.deepEqual((await get('mechanical?'+week)).rows.map(r=>r.areaId),[71,72]);
  assert.deepEqual((await get('mechanical?'+week+'&areaId=72')).rows.map(r=>r.areaId),[72]);
  const file=await f.request('mechanical-export?'+week+'&areaId=72',{cookie:f.cookies.admin});
  assert.equal(file.status,200);
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()));
  const sheet=workbook.worksheets[0];
  assert.equal(sheet.getCell('A6').value,'LATADA 7 (2027.1)');
  assert.equal(sheet.getCell('C6').value,'B');
  assert.equal(sheet.getCell('A7').value,'HECTARES DO DIA');
 }finally{await f.pg.close()}
});
