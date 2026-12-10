import test from 'node:test';
import assert from 'node:assert/strict';
import forge from 'node-forge';
import {randomBytes} from 'node:crypto';
import {setup} from './profiles-fixture.mjs';
import {runAutomaticFiscalSync,runFiscalSync} from '../src/fiscal-sync.mjs';
import {sealAutomationPassword,openAutomationPassword} from '../src/fiscal-certificate.mjs';
import {fixtureXml} from './operations-fixtures.mjs';
import {parseDistribution} from '../src/fiscal-distribution.mjs';

function certificate(password){const pair=forge.pki.rsa.generateKeyPair(1024),cert=forge.pki.createCertificate();cert.publicKey=pair.publicKey;cert.serialNumber='01';cert.validity.notBefore=new Date(Date.now()-86400000);cert.validity.notAfter=new Date(Date.now()+86400000);cert.setSubject([{name:'commonName',value:'TEST UAL:32565444000160'}]);cert.setIssuer(cert.subject.attributes);cert.sign(pair.privateKey,forge.md.sha256.create());return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(pair.privateKey,cert,password,{algorithm:'3des'})).getBytes(),'binary');}

test('SEFAZ 656 recovers its returned NSU without importing documents or bypassing the one-hour wait',async()=>{
 const f=await setup(),previousKey=process.env.FISCAL_VAULT_KEY,password='synthetic-nsu-recovery',pfx=certificate(password);process.env.FISCAL_VAULT_KEY=randomBytes(32).toString('base64');
 try{
  assert.equal((await f.request('fiscal-certificate',{cookie:f.cookies.admin,body:{file:pfx.toString('base64'),password,automatic:true}})).status,200);
  const response=parseDistribution('<retDistDFeInt><cStat>656</cStat><xMotivo>Consumo indevido: deve ser utilizado o ultNSU</xMotivo><ultNSU>000000000000500</ultNSU></retDistDFeInt>');
  let calls=0;const blocked=await runAutomaticFiscalSync(f.db,{fetcher:async(bytes,pass,nsu)=>{calls++;assert.equal(nsu,'000000000000000');return response;}});
  assert.equal(blocked.status,'656');assert.equal(blocked.more,false);assert.equal(blocked.complete,0);
  let state=(await f.query('SELECT * FROM fiscal_sync')).rows[0];assert.equal(state.nsu,'000000000000500');assert.equal(state.last_success_at,null);assert.equal(state.lease_token,null);assert.ok(new Date(state.next_at)-new Date(state.last_attempt_at)>=3599000);
  assert.equal((await f.query('SELECT count(*)::int AS n FROM fiscal_documents')).rows[0].n,0);
  await f.db.initialize();assert.equal((await f.query('SELECT nsu FROM fiscal_sync')).rows[0].nsu,'000000000000500');
  assert.equal((await runAutomaticFiscalSync(f.db,{fetcher:async()=>{calls++;throw Error('must wait')}})).waiting,true);
  await assert.rejects(runFiscalSync(f.db,{uid:1,password,fetcher:async()=>{calls++;throw Error('must wait')}}),e=>e.status===429);assert.equal(calls,1);
  // Only the synthetic fixture clock is advanced; no real SEFAZ request is made.
  await f.query('UPDATE fiscal_sync SET next_at=NULL');
  const resumed=await runAutomaticFiscalSync(f.db,{fetcher:async(bytes,pass,nsu)=>{calls++;assert.equal(nsu,'000000000000500');return {status:'138',message:'Documentos localizados',nsu:'000000000000501',maxNsu:'000000000000501',documents:[{nsu:'000000000000501',schema:'procNFe_v4.00.xsd',xml:fixtureXml(333)}]};}});
  assert.equal(resumed.complete,1);assert.equal(calls,2);state=(await f.query('SELECT * FROM fiscal_sync')).rows[0];assert.equal(state.nsu,'000000000000501');assert.ok(state.last_success_at);
  for(const result of [parseDistribution('<retDistDFeInt><cStat>656</cStat><xMotivo>Consumo indevido</xMotivo></retDistDFeInt>'),{...response,nsu:'000000000000499'},{...response,nsu:'invalid'},{...response,nsu:'000000000000502',maxNsu:'000000000000501'},{...response,status:'999',nsu:'000000000000502'}]){
   await f.query('UPDATE fiscal_sync SET next_at=NULL');await runAutomaticFiscalSync(f.db,{fetcher:async()=>result});assert.equal((await f.query('SELECT nsu FROM fiscal_sync')).rows[0].nsu,'000000000000501');
  }
 }finally{pfx.fill(0);if(previousKey===undefined)delete process.env.FISCAL_VAULT_KEY;else process.env.FISCAL_VAULT_KEY=previousKey;await f.pg.close()}
});
test('automatic capture protects the A1, runs without browser passwords, persists NSU and respects cooldown and pause',async()=>{
 const f=await setup(),previousKey=process.env.FISCAL_VAULT_KEY,password='synthetic-automation-pass',pfx=certificate(password),call=(path,body)=>f.request(path,{cookie:f.cookies.admin,body});
 const json=async(path,body)=>{const r=await call(path,body);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  delete process.env.FISCAL_VAULT_KEY;
  assert.equal((await call('fiscal-certificate',{file:pfx.toString('base64'),password,automatic:true})).status,503);
  assert.equal((await json('fiscal-certificate')).present,false);
  process.env.FISCAL_VAULT_KEY=randomBytes(32).toString('base64');
  const sealed=sealAutomationPassword(password,'test-fingerprint');assert.equal(openAutomationPassword(sealed,'test-fingerprint').toString(),password);assert.throws(()=>openAutomationPassword(sealed,'other-fingerprint'));
  await json('fiscal-certificate',{file:pfx.toString('base64'),password,automatic:true});const config=await json('fiscal-certificate');assert.equal(config.automatic.enabled,true);assert.equal(config.vaultReady,true);assert.ok(!JSON.stringify(config).includes(password));assert.equal(config.encrypted,undefined);
  const secret=(await f.query('SELECT encrypted_password FROM fiscal_automation')).rows[0].encrypted_password;assert.ok(!JSON.stringify(secret).includes(password));assert.ok(!JSON.stringify((await f.query('SELECT * FROM audit')).rows).includes(password));
  const key=fixtureXml().match(/Id="NFe(\d+)"/)[1];let calls=0;
  const fetcher=async(bytes,pass,nsu)=>{calls++;assert.deepEqual(bytes,pfx);assert.equal(pass,password);assert.equal(nsu,String(calls-1).padStart(15,'0'));return {status:'138',message:'Documentos localizados',nsu:String(calls).padStart(15,'0'),maxNsu:'000000000000002',documents:[{nsu:String(calls).padStart(15,'0'),schema:'resNFe_v1.01.xsd',xml:`<resNFe><chNFe>${key}</chNFe><CNPJ>11222333000181</CNPJ><xNome>Fornecedor</xNome><vNF>123.45</vNF><dhEmi>2026-12-10T10:00:00-03:00</dhEmi><cSitNFe>1</cSitNFe></resNFe>`}]};};
  assert.equal((await runAutomaticFiscalSync(f.db,{fetcher})).more,true);
  assert.equal((await runAutomaticFiscalSync(f.db,{fetcher})).more,false);
  assert.equal((await runAutomaticFiscalSync(f.db,{fetcher})).waiting,true);assert.equal(calls,2);
  assert.equal((await json('fiscal-list')).total,1);assert.equal((await json('fiscal-sync',{})).waiting,true);
  const sync=(await f.query('SELECT * FROM fiscal_sync')).rows[0];assert.equal(sync.nsu,'000000000000002');assert.ok(sync.next_at&&sync.last_success_at);
  await f.query('UPDATE fiscal_sync SET next_at=NULL');const failed=await runAutomaticFiscalSync(f.db,{fetcher:async()=>{throw Error('synthetic connection failure')}});assert.equal(failed.error,true);assert.match(failed.message,/comunicação/);
  await f.query('UPDATE fiscal_sync SET next_at=NULL');
  const invalid=await runAutomaticFiscalSync(f.db,{fetcher:async()=>({status:'138',nsu:'000000000000003',maxNsu:'000000000000003',documents:[{nsu:'000000000000003',schema:'procNFe_v4.00.xsd',xml:'<invalid/>'}]})});
  assert.equal(invalid.error,true);assert.match(invalid.message,/importar um documento/);assert.doesNotMatch(invalid.message,/certificado/);assert.equal((await f.query('SELECT nsu FROM fiscal_sync')).rows[0].nsu,'000000000000002');assert.equal((await f.query('SELECT nsu FROM fiscal_sync')).rows[0].nsu,'000000000000002');
  assert.equal((await call('fiscal-certificate',{password:'incorrect',automatic:true})).status,400);assert.equal((await json('fiscal-certificate')).automatic.enabled,true);
  await json('fiscal-automation',{enabled:false});assert.equal((await runAutomaticFiscalSync(f.db,{fetcher})).enabled,false);assert.equal((await f.query('SELECT encrypted_password FROM fiscal_automation')).rows[0].encrypted_password,null);
  await json('fiscal-certificate',{password,automatic:true});assert.equal((await json('fiscal-certificate')).automatic.enabled,true);
  await f.db.initialize();assert.equal((await json('fiscal-certificate')).automatic.enabled,true);
  await f.query('UPDATE fiscal_sync SET next_at=NULL');delete process.env.FISCAL_VAULT_KEY;assert.equal((await runAutomaticFiscalSync(f.db,{fetcher})).error,true);assert.equal(calls,2);
 }finally{pfx.fill(0);if(previousKey===undefined)delete process.env.FISCAL_VAULT_KEY;else process.env.FISCAL_VAULT_KEY=previousKey;await f.pg.close()}
});

test('concurrent capture shares the database lease and revoked access stops network requests',async()=>{
 const f=await setup(),previousKey=process.env.FISCAL_VAULT_KEY,password='concurrency-test',pfx=certificate(password);process.env.FISCAL_VAULT_KEY=randomBytes(32).toString('base64');
 try{
  assert.equal((await f.request('fiscal-certificate',{cookie:f.cookies.admin,body:{file:pfx.toString('base64'),password,automatic:true}})).status,200);
  let release,entered;const started=new Promise(resolve=>entered=resolve),hold=new Promise(resolve=>release=resolve);
  const first=runAutomaticFiscalSync(f.db,{fetcher:async()=>{entered();await hold;return {status:'137',message:'Nenhum documento',nsu:'000000000000000',maxNsu:'000000000000000',documents:[]};}});await started;
  assert.equal((await runAutomaticFiscalSync(f.db,{fetcher:()=>{throw Error('duplicate request')}})).waiting,true);release();await first;
  await f.query("UPDATE profiles SET system_admin=false,permissions=$1 WHERE id=(SELECT profile_id FROM users WHERE id=1)",[JSON.stringify(['fiscal.view','fiscal.configure'])]);await f.query('UPDATE fiscal_sync SET next_at=NULL');
  let called=false;assert.equal((await runAutomaticFiscalSync(f.db,{fetcher:async()=>{called=true}})).error,true);assert.equal(called,false);
 }finally{pfx.fill(0);if(previousKey===undefined)delete process.env.FISCAL_VAULT_KEY;else process.env.FISCAL_VAULT_KEY=previousKey;await f.pg.close()}
});
