// Run after: npm install --no-save --package-lock=false @electric-sql/pglite
// node --test tests/profiles.integration.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';

test('Migração, permissões e administração em PostgreSQL (PGlite)',async t=>{
 const f=await setup(),{pg,db,query,request,cookies}=f;
 const admin=(path,body)=>request(path,{cookie:cookies.admin,body});
 const getProfile=async id=>(await query('SELECT * FROM profiles WHERE id=$1',[id])).rows[0];
 let profileId,userId,customCookie;
 try{
 await t.test('migração preserva contas, datas e perfis existentes e pode reiniciar',async()=>{
  const before=await query('SELECT id,name,profile_id FROM users ORDER BY id');
  assert.equal(before.rows.length,3);assert(before.rows.every(r=>r.profile_id));
  assert.equal(JSON.parse((await query('SELECT data FROM prunings WHERE id=1')).rows[0].data)[1],'2027.1');
  await db.initialize();
  assert.deepEqual((await query('SELECT id,name,profile_id FROM users ORDER BY id')).rows,before.rows);
  assert.equal((await query('SELECT * FROM profiles')).rows.length,3);
 });
 await t.test('consulta lê sem escrever; operador não administra usuários/perfis',async()=>{
  assert.equal((await request('areas',{cookie:cookies.consulta})).status,200);
  assert.equal((await request('areas',{cookie:cookies.consulta,body:{data:['2','A',1,'Uva','']}})).status,403);
  assert.equal((await request('profiles',{cookie:cookies.operador,body:{name:'Invasão',active:true,permissions:[]}})).status,403);
  assert.equal((await request('users',{cookie:cookies.operador})).status,403);
 });
 await t.test('cria perfil, vincula usuário e restringe endpoints',async()=>{
  const result=await admin('profiles',{name:'Campo',active:true,permissions:['home.view','areas.view']});
  assert.equal(result.status,200);profileId=(await result.json()).id;
  const user=await admin('users',{name:'campo',profile_id:profileId,pass:'Teste-123!'});
  assert.equal(user.status,200);userId=(await user.json()).id;
  const login=await request('login',{body:{name:'campo',pass:'Teste-123!'}});
  customCookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('areas',{cookie:customCookie})).status,200);
  assert.equal((await request('products',{cookie:customCookie})).status,403);
  assert.equal((await request('apps',{cookie:customCookie})).status,403);
  assert.equal((await request('dashboard',{cookie:customCookie})).status,200);
 });
 await t.test('não exclui perfil vinculado nem altera Administrador',async()=>{
  assert.equal((await admin('profiles',{id:profileId,version:1,delete:true})).status,409);
  const protectedProfile=(await query('SELECT * FROM profiles WHERE system_admin=true')).rows[0];
  assert.equal((await admin('profiles',{id:protectedProfile.id,version:1,name:'Outro',active:false,permissions:[]})).status,400);
 });
 await t.test('permissões alteradas valem na sessão existente e conflito não sobrescreve',async()=>{
  assert.equal((await admin('profiles',{id:profileId,version:1,name:'Campo',active:true,permissions:['home.view']})).status,200);
  assert.equal((await request('areas',{cookie:customCookie})).status,403);
  assert.equal((await admin('profiles',{id:profileId,version:1,name:'Antigo',active:true,permissions:['areas.view']})).status,409);
  assert.equal((await getProfile(profileId)).name,'Campo');
 });
 await t.test('inativação bloqueia login e sessão existente',async()=>{
  assert.equal((await admin('profiles',{id:profileId,version:2,name:'Campo',active:false,permissions:['home.view']})).status,200);
  assert.equal((await request('dashboard',{cookie:customCookie})).status,401);
  assert.equal((await request('login',{body:{name:'campo',pass:'Teste-123!'}})).status,401);
 });
 await t.test('valida dependências e duplicidade de nome',async()=>{
  assert.equal((await admin('profiles',{name:'Inválido',active:true,permissions:['areas.write']})).status,400);
  assert.equal((await admin('profiles',{name:'Inválido',active:true,permissions:['apps.view']})).status,400);
  assert.equal((await admin('profiles',{name:' campo ',active:true,permissions:[]})).status,409);
 });
 await t.test('protege alteração do próprio administrador e permite excluir perfil sem vínculos',async()=>{
  const adminUser=(await query("SELECT * FROM users WHERE name='admin'")).rows[0];
  const readOnly=(await query("SELECT * FROM profiles WHERE name='Consulta'")).rows[0];
  assert.equal((await admin('users',{id:adminUser.id,version:adminUser.version,name:'admin',profile_id:readOnly.id})).status,400);
  const created=await admin('profiles',{name:'Temporário',active:true,permissions:[]});
  const id=(await created.json()).id;
  assert.equal((await admin('profiles',{id,version:1,delete:true})).status,200);
  assert.equal((await query('SELECT * FROM profiles WHERE id=$1',[id])).rows.length,0);
 });
 await t.test('gerente limitado não pode elevar privilégios',async()=>{
  const result=await admin('profiles',{name:'Gerente limitado',active:true,permissions:['users.manage','profiles.manage']});
  const id=(await result.json()).id;
  await admin('users',{name:'gerente',profile_id:id,pass:'Teste-123!'});
  const login=await request('login',{body:{name:'gerente',pass:'Teste-123!'}});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('profiles',{cookie,body:{name:'Elevado',active:true,permissions:['audit.view']}})).status,403);
  const adminProfile=(await query('SELECT id FROM profiles WHERE system_admin=true')).rows[0].id;
  assert.equal((await request('users',{cookie,body:{name:'invasor',profile_id:adminProfile,pass:'Teste-123!'}})).status,403);
 });
 await t.test('auditoria registra alterações sem senhas',async()=>{
  const rows=(await query("SELECT * FROM audit WHERE entity IN ('Perfis','Usuários')")).rows;
  assert(rows.some(r=>r.entity==='Perfis'&&r.action==='Exclusão'));
  assert(!JSON.stringify(rows).includes('Teste-123!'));
 });
 }finally{await pg.close()}
});
