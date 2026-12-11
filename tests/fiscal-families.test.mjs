import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {setup} from './profiles-fixture.mjs';
import {fixtureXml} from './operations-fixtures.mjs';
import {productFamily} from '../src/fiscal-families.mjs';
test('NCM suggests editable warehouse families without merging product identities',()=>{
 assert.equal(productFamily({ncm:'31051000'}),'Fertilizantes');
 assert.equal(productFamily({ncm:'38089199'}),'Defensivos e afins');
 assert.equal(productFamily({ncm:'00000000'}),'A classificar');
 assert.equal(productFamily({ncm:'31051000',family_name:'Adubos foliares'}),'Adubos foliares');
 assert.equal(productFamily({kind:'servico'}),'Serviços');
});
test('future confirmed receipts create separate balances; archive, retries, cancelled invoices and families do not inflate stock',async()=>{
 const f=await setup();
 const json=async(a,b)=>{const r=await f.request(a,{cookie:f.cookies.admin,body:b});assert.equal(r.status,200,await r.clone().text());return r.json()};
 const sample=(n,code='P001')=>Buffer.from(fixtureXml(n).replace('<uCom>','<NCM>31051000</NCM><uCom>').replace('P001',code)).toString('base64');
 try{
  const doc=await json('fiscal-import',{file:sample(701)});
  await json('fiscal-import',{file:sample(702,'P002')});
  let products=await json('fiscal-products');
  assert.equal(products.length,2);assert(products.every(p=>p.family==='Fertilizantes'&&!p.stock_product_id));
  assert.equal((await f.query('SELECT count(*)::int AS n FROM stock_moves')).rows[0].n,0);
  const entry=await json('fiscal-entry',{id:doc.id});
  const again=await json('fiscal-entry',{id:doc.id});assert.equal(entry.id,again.id);
  let invoice=await json('invoice?id='+entry.id);
  assert(invoice.mappings['1']);assert.deepEqual(invoice.stock_conversions['1'],{unit:'L',factor:1});
  assert.equal((await f.query('SELECT count(*)::int AS n FROM stock_moves')).rows[0].n,0);
  let p=(await json('fiscal-products')).find(p=>p.source_code==='P001');assert.equal(Number(p.stock_balance),0);
  const confirm={id:invoice.id,version:invoice.version,confirm:true,mappings:invoice.mappings,conversions:invoice.stock_conversions,paymentPlan:invoice.document.installments};
  await json('invoice',confirm);
  assert.equal((await f.request('invoice',{cookie:f.cookies.admin,body:confirm})).status,409);
  p=(await json('fiscal-products')).find(p=>p.source_code==='P001');assert.equal(Number(p.stock_balance),10);
  await json('fiscal-products',{...p,family_name:'Adubos foliares'});
  p=(await json('fiscal-products')).find(p=>p.source_code==='P001');assert.equal(p.family,'Adubos foliares');assert.equal(Number(p.stock_balance),10);
  const next=await json('fiscal-import',{file:sample(703)});const nextEntry=await json('fiscal-entry',{id:next.id});
  invoice=await json('invoice?id='+nextEntry.id);assert.equal(invoice.mappings['1'],p.stock_product_id);
  await json('invoice',{id:invoice.id,version:invoice.version,confirm:true,mappings:invoice.mappings,conversions:invoice.stock_conversions,paymentPlan:invoice.document.installments});
  assert.equal(Number((await json('fiscal-products')).find(p=>p.source_code==='P001').stock_balance),20);
  const second=(await f.query("SELECT id FROM fiscal_documents WHERE document->>'number'='702'")).rows[0];
  await json('fiscal-entry',{id:second.id});
  products=await json('fiscal-products');assert.notEqual(products[0].stock_product_id,products[1].stock_product_id);assert.equal(Number(products[1].stock_balance),0);
  const cancelled=await json('fiscal-import',{file:sample(704,'P003')});
  await f.query("UPDATE fiscal_documents SET document=document || '{\"cancelled\":true}'::jsonb WHERE id=$1",[cancelled.id]);
  assert.equal((await f.request('fiscal-entry',{cookie:f.cookies.admin,body:{id:cancelled.id}})).status,400);
  assert.equal((await f.query('SELECT count(*)::int AS n FROM stock_moves')).rows[0].n,2);
  const response=await f.request('fiscal-catalog-export?type=products&family=Adubos%20foliares',{cookie:f.cookies.admin});
  assert.equal(response.status,200);const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await response.arrayBuffer()));const sheet=book.worksheets[0];
  assert.equal(sheet.rowCount,3);assert.equal(sheet.getCell('H3').value,'Adubos foliares');assert.equal(Number(sheet.getCell('I3').value),20);assert.equal(sheet.views[0].showGridLines,false);
 }finally{await f.pg.close()}
});

test('catalog family filter, header ordering and XLSX use the same selection',async()=>{
 const {JSDOM}=await import('jsdom'),vm=await import('node:vm'),{readFileSync}=await import('node:fs');
 const dom=new JSDOM(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),{url:'http://localhost',runScripts:'outside-only'}),w=dom.window,context=dom.getInternalVMContext();
 try{
  w.structuredClone=structuredClone;w.ResizeObserver=class{observe(){}disconnect(){}};
  const run=s=>vm.runInContext(s,context);
  for(const script of w.document.querySelectorAll('script:not([src]):not([type="module"])'))run(script.textContent);
  for(const file of ['operations','fiscal'])run(readFileSync(new URL('../public/'+file+'.js',import.meta.url),'utf8'));
  context.rows=[{id:2,name:'Adubo B',family:'Fertilizantes',stock_balance:'20',stock_unit:'L'},{id:1,name:'Fruta',family:'Frutas',stock_balance:null}];
  run("api=async()=>rows;me={system_admin:true};view='fiscalproducts';root.innerHTML='<main id=content></main>'");
  await run('fiscalCatalogPage()');
  const q=s=>w.document.querySelector(s);
  assert.equal(q('#fiscal-catalog-list tbody tr td').textContent,'0001');
  q('#fiscal-family-filter').value='Fertilizantes';q('#fiscal-family-filter').onchange();
  assert.equal(w.document.querySelectorAll('#fiscal-catalog-list tbody tr').length,1);
  assert.match(q('#fiscal-catalog-list').textContent,/20 L/);assert.match(q('#fiscal-catalog-export').href,/family=Fertilizantes/);
  q('#fiscal-catalog-list th button').click();assert.match(q('#fiscal-catalog-export').href,/sort=0%3Adesc/);
 }finally{w.close()}
});
