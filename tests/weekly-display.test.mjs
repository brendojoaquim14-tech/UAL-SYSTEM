import test from 'node:test';import assert from 'node:assert/strict';import ExcelJS from 'exceljs';
import {mechanicalCalendar} from '../src/field-calculations.mjs';
import {mechanicalWorkbook} from '../src/mechanical-export.mjs';
test('weekly screen and XLSX omit not-performed rows and show two decimal totals',async()=>{
 const days=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
 const make=(id,realization,areaId)=>({id,realization,areaId,cycle:'2027.1',areaData:[areaId,'A',.98,'Uva'],entry:{date:days[0],areaHa:.98,productName:'Produto '+id,dose:100,unit:'ml',form:'Mãozinha'}});
 const rows=[make(1,'Realizado',1),make(2,'Não realizado',2)];
 const model=mechanicalCalendar(rows,days,3,days[0]);assert.equal(model.sectors.length,1);assert.equal(model.daily[0].hectares,.98);assert.equal(model.daily[0].required,1);
 const book=new ExcelJS.Workbook();await book.xlsx.load(await mechanicalWorkbook({from:days[0],rows,forms:['Mãozinha'],capacity:3,notes:[]}));
 const sheet=book.worksheets[0];assert.equal(sheet.getCell('I6').value,'Produto 1 100 ml/ha');assert.equal(sheet.getCell('I7').numFmt,'0.00');assert.equal(sheet.getCell('I9').numFmt,'0.00');assert.equal(sheet.rowCount,9);
});

test('field-to-invoice link requires a selected candidate and preserves its fiscal data',async()=>{
 const {JSDOM}=await import('jsdom'),vm=await import('node:vm'),{readFileSync}=await import('node:fs');
 const dom=new JSDOM(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),{url:'http://localhost',runScripts:'outside-only'}),w=dom.window,context=dom.getInternalVMContext();
 try{
  w.ResizeObserver=class{observe(){}disconnect(){}};w.structuredClone=structuredClone;w.alert=message=>{throw Error(message)};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  const run=s=>vm.runInContext(s,context);
  for(const script of w.document.querySelectorAll('script:not([src]):not([type="module"])'))run(script.textContent);
  for(const file of ['operations','fiscal'])run(readFileSync(new URL('../public/'+file+'.js',import.meta.url),'utf8'));
  const sent=[];context.stub=async(path,body)=>{if(body){sent.push(body);return {id:2}}return [{id:2,version:3,issuer:'11222333000181',source_code:'A1',name:'ACTARA 250 WG 1KG',unit:'KG',ncm:'38089199',kind:'produto',stock_product_id:null},{id:3,name:'Pneu',kind:'produto',issuer:'11222333000181'}]};
  run("api=stub;db.products=[{id:1,data:['Actara','Actara']}];me={system_admin:true}");
  await run('linkFieldFiscal(1)');assert.equal(sent.length,0);
  const button=w.document.querySelector('[data-confirm-fiscal-link]');assert(button);assert.equal(w.document.querySelectorAll('[data-confirm-fiscal-link]').length,1);
  await button.onclick();assert.equal(sent[0].stock_product_id,1);assert.equal(sent[0].ncm,'38089199');assert.equal(sent[0].version,3);
 }finally{w.close()}
});
