import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('existing accounts use classic except Sergio Batista; future choices and new accounts persist',async()=>{
 const f=await setup(),{query,db,request,cookies}=f;
 try{
  await query('DELETE FROM migrations WHERE id=13');
  await query(`ALTER TABLE users ALTER COLUMN preferences SET DEFAULT '{"language":"pt-BR","theme":"light"}'::jsonb`);
  await query(`UPDATE users SET preferences='{"language":"it","theme":"dark","sidebarStyle":"brand"}'::jsonb WHERE name='admin'`);
  await query(`INSERT INTO users(name,display_name,role,salt,hash,preferences)
   VALUES('batista','Sergio Batista','Consulta','test','test','{"language":"es","theme":"dark","sidebarStyle":"classic"}'),
   ('outro.sergio','Sergio Santos','Consulta','test','test','{"language":"pt-BR","theme":"light","sidebarStyle":"brand"}')`);
  await db.initialize();
  const prefs=async name=>(await query('SELECT preferences FROM users WHERE name=$1',[name])).rows[0].preferences;
  assert.deepEqual(await prefs('admin'),{language:'it',theme:'dark',sidebarStyle:'classic'});
  assert.deepEqual(await prefs('batista'),{language:'es',theme:'dark',sidebarStyle:'brand'});
  assert.equal((await prefs('outro.sergio')).sidebarStyle,'classic');
  assert.equal((await query("SELECT id FROM users WHERE preferences->>'sidebarStyle'='brand'")).rows.length,1);
  const backup=(await query("SELECT previous,current FROM audit WHERE actor='Migração de visual padrão' AND record=(SELECT id FROM users WHERE name='admin') ORDER BY id DESC LIMIT 1")).rows[0];
  assert.equal(JSON.parse(backup.previous).preferences.sidebarStyle,'brand');
  assert.equal(JSON.parse(backup.current).preferences.sidebarStyle,'classic');
  assert.equal((await request('preferences',{cookie:cookies.admin,body:{sidebarStyle:'brand'}})).status,200);
  await query(`UPDATE users SET preferences=preferences || '{"sidebarStyle":"classic"}'::jsonb WHERE name='batista'`);
  const auditCount=(await query("SELECT count(*)::int AS n FROM audit WHERE actor='Migração de visual padrão'")).rows[0].n;
  await db.initialize();
  assert.equal((await prefs('admin')).sidebarStyle,'brand');
  assert.equal((await prefs('batista')).sidebarStyle,'classic');
  assert.equal((await query("SELECT count(*)::int AS n FROM audit WHERE actor='Migração de visual padrão'")).rows[0].n,auditCount);
  await query("INSERT INTO users(name,role,salt,hash) VALUES('novo','Consulta','test','test')");
  assert.deepEqual(await prefs('novo'),{language:'pt-BR',theme:'light',sidebarStyle:'classic'});
 }finally{await f.pg.close()}
});
