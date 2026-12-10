import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {setup} from './profiles-fixture.mjs';
import {fixtureXml} from './operations-fixtures.mjs';
import {parseFiscal} from '../src/fiscal.mjs';

const keyOf=xml=>xml.match(/Id="NFe(\d+)"/)[1];
const file=xml=>Buffer.from(xml).toString('base64');
function returnXml(number,key,item=false){
 let xml=fixtureXml(number).replace('<ide>','<ide><finNFe>4</finNFe><natOp>Devolucao</natOp>');
 return item?xml.replace('</det>',`<DFeReferenciado><chaveAcesso>${key}</chaveAcesso><nItem>1</nItem></DFeReferenciado></det>`):xml.replace('</ide>',`<NFref><refNFe>${key}</refNFe></NFref></ide>`);
}
function cancellation(key,nsu){return {nsu,schema:'procEventoNFe_v1.00.xsd',xml:`<procEventoNFe><evento><infEvento><chNFe>${key}</chNFe><tpEvento>110111</tpEvento><dhEvento>2026-12-10T14:00:00-03:00</dhEvento><detEvento><descEvento>Cancelamento</descEvento></detEvento></infEvento></evento><retEvento><infEvento><cStat>135</cStat><nProt>1</nProt></infEvento></retEvento></procEventoNFe>`};}

test('return invoices retain their original XML and link both historical and item-level references',async()=>{
 const f=await setup(),original=fixtureXml(330),key=keyOf(original),legacy=returnXml(331,key),current=returnXml(332,key,true);
 const json=async(path,body)=>{const response=await f.request(path,{cookie:f.cookies.admin,body});assert.equal(response.status,200,await response.clone().text());return response.json();};
 try{
  for(const xml of [legacy,current]){const parsed=parseFiscal(file(xml));assert.equal(parsed.document.purpose,'4');assert.deepEqual(parsed.document.referencedKeys,[key]);assert.equal(parsed.bytes.toString(),xml);}
  const earlier=await json('fiscal-import',{file:file(current)});let detail=await json('fiscal-document?id='+earlier.id);assert.deepEqual(detail.references,[]);assert.deepEqual(detail.document.referencedKeys,[key]);
  const originalRow=await json('fiscal-import',{file:file(original)}),legacyRow=await json('fiscal-import',{file:file(legacy)});
  detail=await json('fiscal-document?id='+originalRow.id);assert.equal(detail.relatedReturns.length,2);assert.equal(detail.document.cancelled,undefined);assert.equal(detail.document.totalCents,12345);
  assert.equal((await json('fiscal-document?id='+earlier.id)).references[0].id,originalRow.id);
  await json('fiscal-import',{file:file(current)});assert.equal((await json('fiscal-document?id='+originalRow.id)).relatedReturns.length,2);
  await f.db.archiveFiscalDistribution(cancellation(keyOf(current),'000000000000010'),1);
  detail=await json('fiscal-document?id='+originalRow.id);assert.equal(detail.relatedReturns.find(r=>r.id===earlier.id).cancelled,true);assert.equal(detail.relatedReturns.find(r=>r.id===legacyRow.id).cancelled,false);assert.equal(detail.document.cancelled,undefined);
  // A new cancellation still updates an older invoice; issuance is not a 24-hour capture filter.
  await f.db.archiveFiscalDistribution(cancellation(key,'000000000000011'),1);await f.db.archiveFiscalDistribution(cancellation(key,'000000000000011'),1);
  assert.equal((await json('fiscal-document?id='+originalRow.id)).document.cancelled,true);assert.equal((await f.query('SELECT count(*)::int AS n FROM fiscal_distributed')).rows[0].n,2);
  assert.equal((await f.query('SELECT count(*)::int AS n FROM stock_moves')).rows[0].n,0);
  // Upgrade old imported records without requiring their XML to be imported again.
  await f.query("UPDATE fiscal_documents SET document=document-'purpose'-'referencedKeys'-'referencesVersion' WHERE id=$1",[legacyRow.id]);await f.db.initialize();
  detail=await json('fiscal-document?id='+legacyRow.id);assert.equal(detail.document.purpose,'4');assert.deepEqual(detail.document.referencedKeys,[key]);assert.equal(detail.references[0].cancelled,true);
  const downloaded=await f.request('fiscal-xml?id='+legacyRow.id,{cookie:f.cookies.admin});assert.equal(Buffer.from(await downloaded.arrayBuffer()).toString(),legacy);
  const exported=await f.request('fiscal-export?direction=recebida',{cookie:f.cookies.admin}),book=new ExcelJS.Workbook();await book.xlsx.load(await exported.arrayBuffer());const rows=book.worksheets[0].getSheetValues().filter(Boolean);
  assert.ok(rows.some(r=>r[2]==='332'&&r[7]==='Cancelada · Devolução · XML disponível'));assert.equal(book.worksheets[0].views[0].showGridLines,false);
 }finally{await f.pg.close()}
});
