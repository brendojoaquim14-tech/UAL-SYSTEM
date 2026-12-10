import test from 'node:test';import assert from 'node:assert/strict';import ExcelJS from 'exceljs';
import {mechanicalWorkbook} from '../src/mechanical-export.mjs';import {setup} from './profiles-fixture.mjs';
test('weekly workbook uses green fills, multiline products, correct totals and fitted pages without gridlines',async()=>{
 const data={from:'2027-01-04',capacity:8,forms:['Mãozinha'],notes:[{area_id:1,cycle:'2027.1',rootstock:'IAC 766',monitoring:'Monitoria',notes:'Observação'}],rows:[1,2].map(id=>({id,areaId:1,cycle:'2027.1',areaData:['1','A',10,'Ruby Rush'],pruningDate:'2026-12-01',realization:'Não realizado',entry:{date:'2027-01-04',productName:id===1?'Produto A':'Produto B',dose:id*500,unit:'ml',areaHa:10,form:'Mãozinha'}}))};
 const book=new ExcelJS.Workbook();await book.xlsx.load(await mechanicalWorkbook(data,{today:'2027-01-04'}));const sheet=book.worksheets[0];
 assert.equal(sheet.views[0].showGridLines,false);assert.notEqual(sheet.pageSetup.showGridLines,true);assert.equal(sheet.pageSetup.orientation,'landscape');assert.equal(sheet.pageSetup.fitToWidth,1);assert.equal(sheet.getCell('I4').value,1);assert.equal(sheet.getCell('I6').value,'Produto A 500 ml/ha\nProduto B 1.000 ml/ha');assert.equal(sheet.getCell('I6').fill.fgColor.argb,'DDEEDC');assert.equal(sheet.getCell('I7').value,10);assert.equal(sheet.getCell('I8').value,2);assert.equal(sheet.getCell('I9').value,1.25);assert.equal(sheet.getCell('E6').value,'IAC 766');assert.ok(sheet.getRow(6).height>=65);assert.equal(sheet.getCell('I6').alignment.wrapText,true);
 const empty=new ExcelJS.Workbook();await empty.xlsx.load(await mechanicalWorkbook(data,{status:'done'}));assert.equal(empty.worksheets[0].getCell('I6').value,0);
});
test('export reads the real program and respects view permission, dates and form filters',async()=>{
 const f=await setup();try{
  const path='mechanical-export?from=2027-01-04&to=2027-01-10';let r=await f.request(path,{cookie:f.cookies.consulta});assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/spreadsheetml/);
  assert.equal((await f.request(path)).status,401);assert.equal((await f.request(path.replace('2027-01-10','2027-01-11'),{cookie:f.cookies.admin})).status,400);assert.equal((await f.request(path+'&forms=invalid',{cookie:f.cookies.admin})).status,400);
 }finally{await f.pg.close()}
});
