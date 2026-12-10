import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';
test('account preferences and permission-filtered help',async t=>{
 const f=await setup(),{request,cookies,query,db}=f;
 const call=(path,body,role='admin')=>request(path,{cookie:cookies[role],body});
 const json=async(path,body,role)=>{const response=await call(path,body,role);assert.equal(response.status,200,await response.clone().text());return response.json()};
 try{
  await t.test('authentication, own-account scope and validated partial updates',async()=>{
   for(const path of ['preferences','help','help?q=XML'])assert.equal((await request(path)).status,401);
   assert.deepEqual(await json('preferences'),{language:'pt-BR',theme:'light',sidebarStyle:'classic'});
   await json('preferences',{language:'en'});assert.deepEqual(await json('preferences',{theme:'dark'}),{language:'en',theme:'dark',sidebarStyle:'classic'});
   assert.deepEqual(await json('preferences',{sidebarStyle:'classic'}),{language:'en',theme:'dark',sidebarStyle:'classic'});
   assert.deepEqual(await json('preferences',{theme:'light'}),{language:'en',theme:'light',sidebarStyle:'classic'});
   await json('preferences',{sidebarStyle:'brand'});await json('preferences',{theme:'dark'});await json('preferences',{sidebarStyle:'classic'});
   assert.deepEqual(await json('preferences',undefined,'consulta'),{language:'pt-BR',theme:'light',sidebarStyle:'classic'});
   for(const body of [{userId:1,theme:'dark'},{id:1,language:'es'},{language:'fr'},{theme:'auto'},{theme:null},{sidebarStyle:'invalid'},{sidebarStyle:null},{}])assert.equal((await call('preferences',body,'consulta')).status,400);
   assert.deepEqual(await json('preferences',undefined,'consulta'),{language:'pt-BR',theme:'light',sidebarStyle:'classic'});
  });
  await t.test('preferences persist after restart and next sign-in',async()=>{
   await db.initialize();await json('logout',{});
   const login=await request('login',{body:{name:'admin',pass:'Teste-123!'}});cookies.admin=login.headers.get('set-cookie').split(';')[0];
   const session=await json('session');assert.deepEqual(session.me.preferences,{language:'en',theme:'dark',sidebarStyle:'classic'});
  });
  await t.test('help modules, search and direct article IDs enforce permissions',async()=>{
   const all=await json('help?language=pt-BR',undefined,'consulta');assert.deepEqual(all.modules.map(m=>m.id),['portal','home','products','areas','apps']);assert.ok(all.articles.every(a=>!['invoices','payables','profiles','users','stock','metrics'].includes(a.module)));
   assert.equal((await json('help?q=XML',undefined,'consulta')).articles.length,0);
   assert.equal((await call('help?module=invoices',undefined,'consulta')).status,403);
   assert.equal((await call('help?id=invoice-import',undefined,'consulta')).status,404);
   assert.equal((await call('help?id=generate-applications',undefined,'consulta')).status,404);
   assert.equal((await call('help?language=fr')).status,400);
   const english=await json('help?module=invoices');assert.ok(english.articles.some(a=>a.title==='Import, map and confirm XML'));
   const spanish=await json('help?language=es&module=products');assert.ok(spanish.articles.some(a=>a.title==='Producto principal y dosis'));
   assert.ok((await json('help?language=es&q=contraseña',undefined,'consulta')).articles.length===0);
  });
  await t.test('permission changes affect existing sessions and searches immediately',async()=>{
   const p=await query("SELECT profile_id FROM users WHERE name='consulta'");await query('UPDATE profiles SET permissions=$1 WHERE id=$2',[JSON.stringify(['home.view']),p.rows[0].profile_id]);
   assert.equal((await call('help?module=products',undefined,'consulta')).status,403);
   const help=await json('help?q=Disperse',undefined,'consulta');assert.equal(help.articles.length,0);assert.deepEqual(help.modules.map(m=>m.id),['portal','home']);
   await query('UPDATE profiles SET active=false WHERE id=$1',[p.rows[0].profile_id]);assert.equal((await call('help',undefined,'consulta')).status,401);assert.equal((await call('preferences',{theme:'dark'},'consulta')).status,401);
  });
 }finally{await f.pg.close()}
});
