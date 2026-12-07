import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {setup} from './profiles-fixture.mjs';
import {parseNfe} from '../src/nfe.mjs';
import {readMetricWorkbook} from '../src/metrics.mjs';

export function fixtureXml(number=123){
 let key='35'+'2612'+'11222333000181'+'55'+'001'+String(number).padStart(9,'0')+'1'+'12345678';let sum=0;for(let i=42,w=2;i>=0;i--,w=w===9?2:w+1)sum+=Number(key[i])*w;key+=String(sum%11<2?0:11-sum%11);
 return '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe'+key+'"><ide><mod>55</mod><tpAmb>1</tpAmb><nNF>'+number+'</nNF><serie>1</serie><dhEmi>2026-12-01T10:00:00-03:00</dhEmi></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Fornecedor &amp; Teste</xNome></emit><dest><CNPJ>32565444000160</CNPJ><xNome>Uruás</xNome></dest><det nItem="1"><prod><cProd>P001</cProd><xProd>Produto original</xProd><uCom>LT</uCom><qCom>10.0000</qCom><vUnCom>12.3450000000</vUnCom><vProd>123.45</vProd></prod></det><total><ICMSTot><vNF>123.45</vNF></ICMSTot></total><cobr><dup><nDup>001</nDup><dVenc>2027-01-01</dVenc><vDup>60.00</vDup></dup><dup><nDup>002</nDup><dVenc>2027-02-01</dVenc><vDup>63.45</vDup></dup></cobr></infNFe></NFe><protNFe><infProt><tpAmb>1</tpAmb><cStat>100</cStat><chNFe>'+key+'</chNFe><nProt>135261234567890</nProt></infProt></protNFe></nfeProc>';
}
test('XML parser rejects unsafe, wrong recipient and duplicate item structures',()=>{
 const xml=fixtureXml(),b=s=>Buffer.from(s).toString('base64');
 const parsed=parseNfe(b(xml),['32565444000160']);assert.equal(parsed.document.totalCents,12345);assert.equal(parsed.document.supplierName,'Fornecedor & Teste');assert.equal(parsed.document.items[0].unitPrice,'12.3450000000');assert.deepEqual(parsed.bytes,Buffer.from(xml));
 assert.throws(()=>parseNfe(b(xml),['11222333000181']),/destinada/);
 assert.throws(()=>parseNfe(b(xml.replace('<NFe>','<!DOCTYPE foo [<!ENTITY x SYSTEM "file:///secret">]><NFe>')),['32565444000160']),/externas/);
 assert.throws(()=>parseNfe(b(xml.replace('<cStat>100','<cStat>101')),['32565444000160']),/autorizada/);
 assert.throws(()=>parseNfe(b(xml.replace('12345678','12345679')),['32565444000160']),/conferem|Dígito/);
});
test('metric XLSX selects one largest parcel, preserves zero and excludes spreadsheet errors',async()=>{
 const wb=new ExcelJS.Workbook(),s=wb.addWorksheet('FITO');s.addRow(['SEM','DAP','PARC','Código','Produtos','Unid.','Vol.(L/ha)','Dose/Ha','Dose/100','Forma','Dose/ha','Situação','Observação']);
 s.addRow([1,-14,'L7-AB','1','Produto','ml',750,3500,0,'Forma A',3500,'Obrigatório','Antes da poda']);
 s.addRow([2,0,'L7-AB','1','Produto','ml',750,0,30,'Forma B',{formula:'G3*I3/100',result:225},'Extra','Somente com condição']);
 s.addRow([2,3,'L7-AB','2',{error:'#N/A'},'ml',500,0,0,0]);
 s.addRow([2,7,'L2-ABCD','1','Produto','ml',500,0,4,20]);
 const result=await readMetricWorkbook(Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'),[{id:1,data:['Produto']}]);
 assert.equal(result.parcel,'L7-AB');assert.equal(result.entries.length,2);assert.equal(result.excluded,1);assert.equal(result.entries[0].dap,-14);assert.equal(result.entries[0].dose100,'0');assert.equal(result.entries[1].dose,'225');assert.equal(result.entries[1].notes,'Somente com condição');
});
test('operations on PostgreSQL: invoices, payments, metrics and history',async t=>{
 const ctx=await setup(),{pg,db,query,request,cookies}=ctx;const call=(p,b,role='admin')=>request(p,{body:b,cookie:cookies[role]});const json=async(p,b,role)=>{const r=await call(p,b,role);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{
 await t.test('migration config and module permission enforcement',async()=>{assert.deepEqual((await json('invoice-settings')).recipients,['32565444000160']);assert.equal((await call('invoices',undefined,'consulta')).status,403);assert.equal((await call('invoice-import',{file:''},'operador')).status,403);assert.equal((await call('metric-import',{file:''},'consulta')).status,403);});
 let invoice;
 await t.test('import preserves bytes, searches all invoices and blocks duplicates',async()=>{const xml=fixtureXml();invoice=await json('invoice-import',{file:Buffer.from(xml).toString('base64')});assert.equal(await (await call('invoice-xml?id='+invoice.id)).text(),xml);assert.equal((await call('invoice-import',{file:Buffer.from(xml).toString('base64')})).status,409);const found=await json('invoices?q=Fornecedor');assert.equal(found.total,1);assert.equal(found.rows[0].status,'Pendente');});
 const plan=[{number:'001',due:'2027-01-01',totalCents:6000},{number:'002',due:'2027-02-01',totalCents:6345}];
 await t.test('confirmation is atomic, requires product links and creates exact installments once',async()=>{
  assert.equal((await call('invoice',{id:invoice.id,version:1,confirm:true,mappings:{},paymentPlan:plan})).status,400);assert.equal((await json('payables')).total,0);
  assert.equal((await call('invoice',{id:invoice.id,version:1,confirm:true,mappings:{'1':1},paymentPlan:[{...plan[0],totalCents:1}]})).status,400);
  await json('invoice',{id:invoice.id,version:1,confirm:true,mappings:{'1':1},paymentPlan:plan,conversions:{'1':{unit:'L',factor:1}}});assert.equal((await json('payables')).total,2);assert.equal((await json('payables')).cents,'12345');
  assert.equal((await call('invoice',{id:invoice.id,version:1,confirm:true,mappings:{'1':1},paymentPlan:plan})).status,409);assert.equal((await json('payables')).total,2);
 });
 await t.test('manual payment, no double payment, audited reversal and access control',async()=>{let payable=(await json('payables')).rows[0];assert.equal((await call('payables',{id:payable.id,version:1,paidOn:'2026-12-01',notes:''},'consulta')).status,403);await json('payables',{id:payable.id,version:1,paidOn:'2026-12-01',notes:'Comprovante teste'});assert.equal((await json('payables?status=paid')).total,1);assert.equal((await call('payables',{id:payable.id,version:1,paidOn:'2026-12-01',notes:''})).status,409);await json('payables',{id:payable.id,version:2,reverse:true,notes:'Correção da baixa'});assert.equal((await json('payables?status=paid')).total,0);assert.equal((await json('payables')).total,2);});
 let metric;const entries=[-14,0,7].map((dap,i)=>({id:'row'+i,dap,productId:1,sourceProduct:'Produto',unit:'ml',dose:'100',doseHa:'100',dose100:'0',volume:'500',notes:'Condição original'}));
 await t.test('metrics generate dates around pruning and keep independent realization',async()=>{metric=await json('metrics',{name:'Métrica teste',reference:'poda',active:true,source:'Teste',parcel:'L7-AB',entries});await json('metric-generate',{metricId:metric.id,version:1,areaId:1,cycle:'2027.1',responsible:'Teste'});const apps=await json('apps');assert.deepEqual(apps.map(a=>a.data[0]),['2026-11-16','2026-11-30','2026-12-07']);assert.ok(apps.every(a=>a.data[6]==='Realizado'));apps[0].data[6]='Não realizado';await json('apps',{id:apps[0].id,version:apps[0].version,data:apps[0].data});assert.equal((await json('apps'))[0].data[6],'Não realizado');assert.equal((await call('metric-generate',{metricId:metric.id,version:1,areaId:1,cycle:'2027.1',responsible:'Teste'})).status,409);});
 await t.test('editing metric preserves generated application snapshots and versions',async()=>{await json('metrics',{id:metric.id,version:1,name:'Métrica revisada',reference:'poda',active:true,source:'Teste',parcel:'L7-AB',entries:entries.map(e=>({...e,dose:'200'}))});assert.equal((await json('apps'))[0].schedule.dose,'100');assert.equal((await call('metrics',{id:metric.id,version:1,name:'Obsoleta',reference:'poda',active:true,source:'',parcel:'',entries})).status,409);});
 await t.test('restart migration preserves applications, invoices, payments and users',async()=>{await db.initialize();assert.equal((await json('apps')).length,3);assert.equal((await json('invoices')).total,1);assert.equal((await json('payables')).total,2);assert.equal((await query('SELECT count(*)::int AS n FROM users')).rows[0].n,3);});
 }finally{await pg.close()}
});
