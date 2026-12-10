import https from 'node:https';
import {EventEmitter} from 'node:events';
import {fetchDistribution} from '../src/fiscal-distribution.mjs';
import forge from 'node-forge';
import {lineTotalCents,validateDraft} from '../src/fiscal.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {gzipSync} from 'node:zlib';import {setup} from './profiles-fixture.mjs';import {parseDistribution} from '../src/fiscal-distribution.mjs';import {readCertificate,sealCertificate,openCertificate} from '../src/fiscal-certificate.mjs';
import {fixtureXml} from './operations-fixtures.mjs';
function outgoingXml(){let s=fixtureXml(216).replaceAll('11222333000181','32565444000160').replace('<dest><CNPJ>32565444000160','<dest><CNPJ>28609966000140').replace('<ide>','<ide><natOp>REMESSA PARA INDUSTRIALIZACAO POR ENCOMENDA</natOp>').replaceAll('P001','1.02.030').replace('10.0000','1140.0000').replace('12.3450000000','72.0000000000').replaceAll('123.45','82080.00');const key=s.match(/Id="NFe(\d+)"/)[1];let base=key.slice(0,43),sum=0;for(let i=42,w=2;i>=0;i--,w=w===9?2:w+1)sum+=Number(base[i])*w;const next=base+(sum%11<2?0:11-sum%11);return s.replaceAll(key,next)}
const sample=Buffer.from(outgoingXml()).toString('base64');
test('central fiscal imports outgoing XML, creates catalogues and avoids duplicate inventory',async()=>{
 const f=await setup();const call=(a,b,role='admin')=>f.request(a,{cookie:f.cookies[role],body:b});const json=async(a,b)=>{const r=await call(a,b);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  assert.equal((await call('fiscal-list',undefined,'consulta')).status,403);
  const first=await json('fiscal-import',{file:sample}),second=await json('fiscal-import',{file:sample});assert.equal(first.id,second.id);assert.equal(second.duplicate,true);
  const list=await json('fiscal-list?direction=emitida');assert.equal(list.total,1);assert.equal(list.rows[0].document.totalCents,8208000);assert.equal(list.rows[0].document.nature,'REMESSA PARA INDUSTRIALIZACAO POR ENCOMENDA');
  const parties=await json('fiscal-parties'),products=await json('fiscal-products');assert.equal(parties.length,1);assert.equal(parties[0].document,'28609966000140');assert.equal(parties[0].customer,true);assert.equal(products.length,1);assert.equal(products[0].source_code,'1.02.030');
  assert.equal((await call('fiscal-entry',{id:first.id})).status,400);assert.equal((await f.query('SELECT count(*)::int AS n FROM stock_moves')).rows[0].n,0);
  const xml=await call('fiscal-xml?id='+first.id);assert.deepEqual(Buffer.from(await xml.arrayBuffer()),Buffer.from(sample,'base64'));
  await json('fiscal-parties',{...parties[0],name:'COOPA revisada'});assert.equal((await call('fiscal-parties',{...parties[0],name:'Old'})).status,409);
  await json('fiscal-import',{file:sample});assert.equal((await json('fiscal-parties'))[0].name,'COOPA revisada');
  const draft=await json('fiscal-drafts',{document:{customerId:parties[0].id,nature:'Remessa',referenceId:first.id,items:[{productId:products[0].id,quantity:'1140',unitPrice:'72',cfop:'5901'}]}});const drafts=await json('fiscal-drafts');assert.equal(drafts[0].document.totalCents,8208000);assert.equal(drafts[0].status,'Rascunho');assert.equal((await call('fiscal-drafts',{id:draft.id,version:999,document:drafts[0].document})).status,409);
  assert.equal((await call('fiscal-sync',{password:'invalid'})).status,400);assert.equal((await call('fiscal-certificate',{file:Buffer.from('invalid').toString('base64'),password:'invalid'})).status,400);
 }finally{await f.pg.close()}
});
test('certificate is encrypted, password is not stored and invalid unlock fails',()=>{const secret=Buffer.from('encrypted PKCS12 sample'),sealed=sealCertificate(secret,'passcode');assert.ok(!JSON.stringify(sealed).includes('passcode'));assert.deepEqual(openCertificate(sealed,'passcode'),secret);assert.throws(()=>openCertificate(sealed,'wrong'),/Senha/);const altered={...sealed,tag:Buffer.alloc(16).toString('base64')};assert.throws(()=>openCertificate(altered,'passcode'));});
test('distribution parser reads official SOAP documents and rejects malformed NSU',()=>{const compressed=gzipSync(Buffer.from('<resNFe><chNFe>123</chNFe></resNFe>')).toString('base64');const xml=`<soap:Envelope xmlns:soap="x"><soap:Body><nfeDistDFeInteresseResponse><retDistDFeInt><cStat>138</cStat><xMotivo>Documentos</xMotivo><ultNSU>000000000000001</ultNSU><maxNSU>000000000000001</maxNSU><loteDistDFeInt><docZip NSU="000000000000001" schema="resNFe_v1.01.xsd">${compressed}</docZip></loteDistDFeInt></retDistDFeInt></nfeDistDFeInteresseResponse></soap:Body></soap:Envelope>`;const r=parseDistribution(xml);assert.equal(r.status,'138');assert.equal(r.documents.length,1);assert.ok(r.documents[0].xml.includes('resNFe'));assert.throws(()=>parseDistribution(xml.replace('NSU="000000000000001"','NSU="invalid"')));});

test('received XML translates to inventory once, manual receipts are idempotent, and cancellation blocks entry',async()=>{
 const f=await setup(),call=(a,b)=>f.request(a,{cookie:f.cookies.admin,body:b}),json=async(a,b)=>{const r=await call(a,b);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
  const saved=await json('fiscal-import',{file:Buffer.from(fixtureXml(333)).toString('base64')}),product=(await json('fiscal-products'))[0];assert.equal(product.issuer,'11222333000181');assert.equal((await json('fiscal-parties'))[0].supplier,true);
  await json('fiscal-products',{...product,stock_product_id:1});
  const entry=await json('fiscal-entry',{id:saved.id}),again=await json('fiscal-entry',{id:saved.id});assert.equal(entry.id,again.id);const pending=await json('invoice?id='+entry.id);assert.equal(pending.mappings['1'],1);assert.equal((await json('stock-moves?product=1')).total,0);
  const body={id:entry.id,version:pending.version,confirm:true,mappings:{'1':1},paymentPlan:[{number:'1',due:'2027-01-01',totalCents:12345}],conversions:{'1':{unit:'L',factor:1}}};await json('invoice',body);assert.equal((await call('invoice',body)).status,409);assert.equal(Number((await json('stock'))[0].balance),10);
  const manual={productId:1,unit:'L',quantity:5,notes:'Entrada avulsa conferida',requestKey:'5bac0d31-2802-416e-b985-8e01c7ce50aa'};await json('stock-entry',manual);assert.equal((await json('stock-entry',manual)).duplicate,true);assert.equal((await call('stock-entry',{...manual,quantity:6})).status,409);assert.equal(Number((await json('stock'))[0].balance),15);
  const key=(await json('fiscal-document?id='+saved.id)).document.key;
  const event={nsu:'000000000000010',schema:'procEventoNFe_v1.00.xsd',xml:`<procEventoNFe><evento><infEvento><chNFe>${key}</chNFe><tpEvento>110111</tpEvento><dhEvento>2026-12-10T10:00:00-03:00</dhEvento><detEvento><descEvento>Cancelamento</descEvento></detEvento></infEvento></evento><retEvento><infEvento><cStat>135</cStat><nProt>1</nProt></infEvento></retEvento></procEventoNFe>`};await f.db.archiveFiscalDistribution(event,1);await f.db.archiveFiscalDistribution(event,1);assert.equal((await json('fiscal-document?id='+saved.id)).document.cancelled,true);assert.equal((await call('fiscal-entry',{id:saved.id})).status,400);assert.equal(Number((await json('stock'))[0].balance),15);
  await json('fiscal-import',{file:Buffer.from(fixtureXml(333)).toString('base64')});assert.equal((await json('fiscal-document?id='+saved.id)).document.cancelled,true);
  const numbering=await json('fiscal-numbering');assert.equal(numbering.next_number,1000);assert.equal(numbering.series,1);await json('fiscal-numbering',{series:1,nextNumber:1000,version:numbering.version});assert.equal((await call('fiscal-numbering',{series:1,nextNumber:1000,version:numbering.version})).status,409);
  const reserve=await f.db.reserveFiscalSync(1);assert.ok(reserve.token);await assert.rejects(f.db.reserveFiscalSync(1),/andamento/);await f.query("UPDATE fiscal_sync SET lease_until=NULL,next_at=now()+interval '1 hour'");await assert.rejects(f.db.reserveFiscalSync(1),/Aguarde/);
 }finally{await f.pg.close()}
});

test('fiscal arithmetic rounds decimal amounts exactly',()=>{assert.equal(lineTotalCents('1','1.005'),101);assert.equal(lineTotalCents('1140','72'),8208000);assert.equal(validateDraft({document:{customerId:1,nature:'Teste',items:[{productId:1,quantity:'2,5',unitPrice:'0,1',cfop:'5901'}]}}).totalCents,25);});
test('A1 validation checks password, company and expiry without exposing private keys',()=>{
 const pair=forge.pki.rsa.generateKeyPair(1024),cert=forge.pki.createCertificate();cert.publicKey=pair.publicKey;cert.serialNumber='01';cert.validity.notBefore=new Date(Date.now()-86400000);cert.validity.notAfter=new Date(Date.now()+86400000);cert.setSubject([{name:'commonName',value:'TEST UAL:32565444000160'}]);cert.setIssuer(cert.subject.attributes);cert.sign(pair.privateKey,forge.md.sha256.create());
 const encode=()=>Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(pair.privateKey,cert,'test-pass',{algorithm:'3des'})).getBytes(),'binary');const valid=encode();const result=readCertificate(valid,'test-pass');assert.equal(result.metadata.document,'32565444000160');assert.equal(result.key,undefined);assert.throws(()=>readCertificate(valid,'wrong'),/inválidos/);
 cert.setSubject([{name:'commonName',value:'TEST OTHER:11222333000181'}]);cert.sign(pair.privateKey,forge.md.sha256.create());assert.throws(()=>readCertificate(encode(),'test-pass'),/CNPJ/);
 cert.setSubject([{name:'commonName',value:'TEST UAL:32565444000160'}]);cert.validity.notAfter=new Date(Date.now()-1000);cert.sign(pair.privateKey,forge.md.sha256.create());assert.throws(()=>readCertificate(encode(),'test-pass'),/vencido/);
});

test('interrupted SEFAZ response fails safely instead of throwing an unhandled stream error',async t=>{
 t.mock.method(https,'request',(url,options,callback)=>{const req=new EventEmitter();req.end=()=>queueMicrotask(()=>{const res=new EventEmitter();res.statusCode=200;callback(res);res.emit('error',new Error('socket closed'))});req.destroy=error=>req.emit('error',error);return req;});await assert.rejects(fetchDistribution(Buffer.from('synthetic'),'test','000000000000000'),e=>e.status===502&&e.message.includes('SEFAZ'));
});
