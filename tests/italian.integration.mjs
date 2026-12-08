import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setup} from './profiles-fixture.mjs';
test('Italian covers every UI key and preserves placeholders',()=>{
 const dictionary=JSON.parse(readFileSync(new URL('../public/ui-it.json',import.meta.url)));
 const keys=readFileSync(new URL('../public/ui-texts.tsv',import.meta.url),'utf8').trim().split('\n').filter(x=>x.trim()).map(x=>x.split('\t')[0]);
 assert.ok(keys.length>=600);
 assert.equal(new Set(keys).size,keys.length);
 for(const key of keys){assert.ok(dictionary[key],key);assert.deepEqual((dictionary[key].match(/\{\d+\}/g)||[]).sort(),(key.match(/\{\d+\}/g)||[]).sort(),key);}
});
test('existing preference constraint migrates, Italian persists and help remains permission-filtered',async()=>{
 const f=await setup();const json=async(path,body,cookie=f.cookies.admin)=>{const r=await f.request(path,{body,cookie});assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  await json('preferences',{language:'es',theme:'dark'});
  await f.query('ALTER TABLE users DROP CONSTRAINT users_preferences_check');
  await f.query("ALTER TABLE users ADD CONSTRAINT users_preferences_check CHECK(jsonb_typeof(preferences)='object' AND preferences->>'language' IN ('pt-BR','en','es') AND preferences->>'theme' IN ('light','dark'))");
  await f.query('DELETE FROM migrations WHERE id=7');await f.db.initialize();
  assert.deepEqual(await json('preferences'),{language:'es',theme:'dark'});
  assert.deepEqual(await json('preferences',{language:'it'}),{language:'it',theme:'dark'});
  await f.db.initialize();await json('logout',{});const login=await f.request('login',{body:{name:'admin',pass:'Teste-123!'}}),cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await json('session',undefined,cookie)).me.preferences.language,'it');
  const help=await json('help',undefined,cookie);assert.equal(help.articles.length,20);assert.ok(help.articles.every(a=>a.title&&a.body&&a.moduleLabel));assert.ok(help.articles.some(a=>a.title==='Prodotto principale e dosi'));
  const search=await json('help?language=it&q=potatura',undefined,f.cookies.consulta);assert.ok(search.articles.length>0);assert.ok(search.articles.every(a=>['portal','home','areas','products','apps'].includes(a.module)));
  assert.equal((await f.request('help?language=it&module=invoices',{cookie:f.cookies.consulta})).status,403);
  assert.equal((await f.request('help?language=it&id=invoice-import',{cookie:f.cookies.consulta})).status,404);
  assert.equal((await json('help?language=it&q=XML',undefined,f.cookies.consulta)).articles.length,0);
  assert.equal((await json('preferences',undefined,f.cookies.consulta)).language,'pt-BR');
 }finally{await f.pg.close()}
});

