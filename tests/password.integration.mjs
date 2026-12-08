import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('temporary passwords require a new password before every protected API, with case-insensitive usernames',async()=>{
 const f=await setup();const req=(p,b,cookie=f.cookies.admin)=>f.request(p,{cookie,body:b});
 const ok=async(p,b,cookie)=>{const r=await req(p,b,cookie);assert.equal(r.status,200,await r.clone().text());return r.json()};
 const login=async(name,pass='Temporaria-123!')=>{const r=await req('login',{name,pass},'');assert.equal(r.status,200,await r.clone().text());return r.headers.get('set-cookie').split(';')[0]};
 try{
  const profile=(await ok('profiles')).find(p=>p.system_admin);assert.equal((await ok('session')).me.display_name,'admin');
  const user=await ok('users',{name:'Brendo',display_name:'Brendo Joaquim',profile_id:profile.id,pass:'Temporaria-123!',must_change_password:true});
  assert.equal((await req('users',{name:'bReNdO',profile_id:profile.id,pass:'Outra-123!'})).status,409);
  assert.equal((await req('users',{name:'Novo',profile_id:profile.id,pass:'Teste-123!',must_change_password:'false'})).status,400);
  const cookies=[];for(const name of ['Brendo','brendo','BRENDO'])cookies.push(await login(name));
  const cookie=cookies[0],session=await ok('session',undefined,cookie);assert.equal(session.me.name,'Brendo');assert.equal(session.me.display_name,'Brendo Joaquim');assert.equal(session.me.must_change_password,true);
  for(const p of ['dashboard','users','profiles','areas','products','metrics','schedules','schedule-filters','invoices','stock','planning','audit','help','preferences']){const r=await req(p,undefined,cookie);assert.equal(r.status,403,p);assert.equal((await r.json()).code,'PASSWORD_CHANGE_REQUIRED');}
  for(const p of ['users','metrics','schedules','stock','preferences'])assert.equal((await req(p,{id:user.id,must_change_password:false},cookie)).status,403,p);
  assert.equal((await req('password',{old:'errada',pass:'Definitiva-456!',confirm:'Definitiva-456!'},cookie)).status,400);
  assert.equal((await req('password',{old:'Temporaria-123!',pass:'Temporaria-123!',confirm:'Temporaria-123!'},cookie)).status,400);
  assert.equal((await req('password',{old:'Temporaria-123!',pass:'Definitiva-456!',confirm:'Outra-456!'},cookie)).status,400);
  assert.equal((await req('password',{old:'Temporaria-123!',pass:'curta',confirm:'curta'},cookie)).status,400);
  assert.equal((await ok('session',undefined,cookie)).me.must_change_password,true);
  await ok('password',{old:'Temporaria-123!',pass:'Definitiva-456!',confirm:'Definitiva-456!'},cookie);
  assert.equal((await ok('session',undefined,cookie)).me.must_change_password,false);await ok('dashboard',undefined,cookie);
  assert.equal((await req('dashboard',undefined,cookies[1])).status,401);
  assert.equal((await req('login',{name:'Brendo',pass:'Temporaria-123!'},'')).status,401);
  assert.equal((await req('login',{name:'brendo',pass:'definitiva-456!'},'')).status,401);
  await login('BRENDO','Definitiva-456!');await f.db.initialize();assert.equal((await ok('session',undefined,cookie)).me.must_change_password,false);
  // Admin resets are authorized, audited, revoke old sessions, and may demand another change.
  const current=(await ok('users')).find(u=>u.id===user.id);assert.equal(current.display_name,'Brendo Joaquim');
  for(const display_name of ['',123,'x'.repeat(151)])assert.equal((await req('users',{...current,display_name})).status,400);

  assert.equal((await req('users',{...current,pass:'Reset-789!',must_change_password:true},f.cookies.operador)).status,403);
  await ok('users',{...current,pass:'Reset-789!',must_change_password:true});assert.equal((await req('dashboard',undefined,cookie)).status,401);
  const resetCookie=await login('brendo','Reset-789!');assert.equal((await ok('session',undefined,resetCookie)).me.must_change_password,true);
  assert.equal((await req('users',{...current,must_change_password:false})).status,409);
  const fresh=(await ok('users')).find(u=>u.id===user.id);await ok('users',{...fresh,display_name:'Brendo Joaquim Gonçalves',must_change_password:false,pass:''});assert.equal((await ok('session',undefined,resetCookie)).me.display_name,'Brendo Joaquim Gonçalves');assert.equal((await ok('session',undefined,resetCookie)).me.name,'Brendo');await f.db.initialize();assert.equal((await ok('session',undefined,resetCookie)).me.display_name,'Brendo Joaquim Gonçalves');await ok('dashboard',undefined,resetCookie);
  const direct=await ok('users',{name:'SemTroca',profile_id:profile.id,pass:'Temporaria-123!',must_change_password:false});const directCookie=await login('sEmTrOcA');await ok('dashboard',undefined,directCookie);
  assert.equal((await ok('session',undefined,f.cookies.admin)).me.must_change_password,false);
  const audit=JSON.stringify((await f.query("SELECT previous,current FROM audit WHERE entity='Usuários'")).rows);for(const secret of ['Temporaria-123!','Definitiva-456!','Reset-789!'])assert.ok(!audit.includes(secret));
  await ok('logout',{},resetCookie);assert.equal((await req('dashboard',undefined,resetCookie)).status,401);
 }finally{await f.pg.close()}
});
