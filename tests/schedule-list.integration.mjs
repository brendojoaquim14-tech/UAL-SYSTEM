import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {schedulesApi} from '../src/schedules-api.mjs';

test('listagem geral retorna cada aplicação com filtros, doses atuais e autorização',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec('CREATE TABLE schedules(id integer,cycle text,area_id integer,created_by text,snapshot jsonb);CREATE TABLE apps(id integer,schedule_id integer,schedule jsonb,data text,version integer DEFAULT 1);CREATE TABLE products(id integer,family_id integer,dose_number integer,family_number integer);');
  for(const [id,cycle,area] of [[1,'2027.1',1],[2,'2027.2',1],[3,'2027.1',2]]){
   await pg.query('INSERT INTO schedules VALUES($1,$2,$3,$4,$5)',[id,cycle,area,'operador',JSON.stringify({reference:'poda',baseDate:'2026-11-30',areaName:'Latada '+area,areaData:[String(area),'A'],metricName:'Base'})]);
  }
  for(let i=1;i<=128;i++)await pg.query('INSERT INTO products VALUES($1,$1,1,$1)',[i]);
  for(let i=1;i<=128;i++){
   const parent=i<=126?1:i===127?2:3,entry={productName:i===1?'Produto 100%':'Produto '+i,productCode:i+'.1',dap:0,dose:'20',dose100:'4',volume:'500',unit:'ml'};
   await pg.query('INSERT INTO apps(id,schedule_id,schedule,data) VALUES($1,$2,$3,$4)',[i,parent,JSON.stringify(entry),JSON.stringify([i===2?'2026-11-29':'2026-11-30','1',String(i),'operador','','2027.1',i===1?'Não realizado':'Realizado'])]);
  }
  const q=(sql,...args)=>({all:async()=>{let i=0;return {results:(await pg.query(sql.replace(/\?/g,()=>'$'+(++i)),args)).rows}}});
  const call=(query='',permissions=['apps.view'],post=false)=>schedulesApi({action:'schedule-applications',req:new Request('http://ual.test/api/schedule-applications?'+query),db:{},me:{permissions},b:{},post,out:x=>x,q});
  assert.equal((await call('fromWeek=40')).total,128);assert.equal((await call('fromWeek=49')).total,128);assert.equal((await call('fromWeek=50')).total,0);await assert.rejects(()=>call('fromWeek=54'),e=>e.status===400);
  const all=await call();assert.equal(all.total,128);assert.equal(all.rows[0].id,2);assert.equal(new Set(all.rows.map(r=>r.id)).size,128);
  const filtered=await call('cycle=2027.1&areaId=1&pruningDate=2026-11-30');assert.equal(filtered.total,126);
  assert.equal((await call('cycle=2027.2')).total,1);assert.equal((await call('areaId=2')).rows[0].id,128);
  assert.equal((await call('pruningDate=2026-12-01')).total,0);
  assert.equal((await call('q='+encodeURIComponent('100%'))).total,1);
  assert.equal((await call('q='+encodeURIComponent('Não realizado'))).total,1);
  assert.equal((await call('q=0126.1')).rows[0].id,126);assert.equal((await call('q=0126.1')).rows[0].entry.productCode,'0126.1');assert.equal((await call('q=0126.1')).rows[0].version,1);
  await pg.query("UPDATE apps SET schedule=jsonb_set(schedule,'{dose}','250') WHERE id=1");
  assert.equal((await call('q='+encodeURIComponent('100%'))).rows[0].entry.dose,250);
  assert.equal((await call('q='+encodeURIComponent('100%'))).rows[0].realization,'Não realizado');
  await assert.rejects(()=>call('',[]),e=>e.status===403);
  await assert.rejects(()=>call('',['apps.write'],true),e=>e.status===405);
 }finally{await pg.close();}
});

