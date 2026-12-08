import {chromium} from 'playwright-core';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setup} from './tests/profiles-fixture.mjs';
import {initializeFamilies} from './src/product-families.mjs';
import {seedReferenceMetric} from './src/metric-seed.mjs';
import ExcelJS from 'exceljs';
const f=await setup(),seed=JSON.parse(readFileSync('data/seed.json','utf8'));
await f.query('DELETE FROM products');
for(const [i,data]of seed.products.entries())await f.query('INSERT INTO products(id,data) VALUES($1,$2)',[i+1,JSON.stringify(data)]);
await f.query('BEGIN');await initializeFamilies({query:f.query});await seedReferenceMetric({query:f.query});await f.query('COMMIT');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:1440,height:960}}),errors=[],calls=[];let delay=0;
await context.route('http://ual.test/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;
 if(path.startsWith('/api/')){calls.push(path);if(delay)await new Promise(r=>setTimeout(r,delay));const response=await f.api.fetch(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.method()==='POST'?{body:req.postData()}: {})}),{DB:f.db});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});}
 const response=await f.api.fetch(new Request(req.url(),{headers:req.headers()}),{DB:f.db});
 return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://ual.test');await page.getByLabel('Usuário',{exact:true}).fill('admin');await page.getByLabel('Senha',{exact:true}).fill('Teste-123!');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.locator('.dashboard-cards').waitFor();
 delay=200;
 await page.evaluate(()=>navigate('products'));await page.getByRole('heading',{name:'Cadastro de produtos',exact:true}).waitFor();
 await page.locator('#query').fill('Disperse');assert.equal(await page.locator('#table tbody tr').count(),1);
 await page.getByRole('button',{name:'Ver doses',exact:true}).click();assert.equal(await page.locator('#table tbody tr').count(),4);
 for(const c of ['1.1','1.2','1.3','1.4'])assert.equal(await page.getByRole('cell',{name:c,exact:true}).count(),1);
 await page.screenshot({path:'catalog-doses-desktop.png',fullPage:true});
 await page.getByRole('button',{name:'Nova dose',exact:true}).click();assert.equal(await page.locator('input[name="0"]').inputValue(),'Disperse');assert.equal(await page.locator('input[name="0"]').getAttribute('readonly'),'');
 await page.locator('input[name="4"]').fill('75');assert.equal(await page.locator('input[name="13"]').inputValue(),'750');await page.getByRole('button',{name:'Salvar',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await page.getByRole('cell',{name:'1.5',exact:true}).waitFor();
 await page.evaluate(()=>navigate('areas'));await page.getByRole('heading',{name:'Cadastro de áreas',exact:true}).waitFor();
 await page.evaluate(()=>navigate('products'));await page.getByRole('heading',{name:'Cadastro de produtos',exact:true}).waitFor();
 const before=calls.length;const t=await page.evaluate(async()=>{const t=performance.now();await navigate('areas');await navigate('products');return performance.now()-t});assert.equal(calls.length,before);console.log('Warm module switching: '+Math.round(t)+' ms, 0 network calls');
 await page.evaluate(()=>navigate('metrics'));await page.getByRole('heading',{name:'Métricas de fitossanitário',exact:true}).waitFor();assert.ok(await page.locator('#metric-rows tbody tr').count());assert.ok(await page.locator('#metric-rows option').count()<100);console.log('Metric initial options:',await page.locator('#metric-rows option').count());
 await page.screenshot({path:'metric-reference-desktop.png',fullPage:true});
 const p=page.locator('[data-field="productId"]').first();await p.focus();assert.ok(await p.locator('option').count()>500);
 const disperse=await page.evaluate(()=>metricDraft.entries.findIndex(e=>e.sourceProduct==='Disperse'&&e.dap===-14));
 const entry=key=>page.locator('[data-entry="'+disperse+'"][data-field="'+key+'"]');
 assert.equal(await entry('dose').inputValue(),'2625');await entry('volume').fill('1000');assert.equal(await entry('dose').inputValue(),'3500');
 await entry('productId').focus();await entry('productId').selectOption('4');assert.equal(await entry('volume').inputValue(),'1000');assert.equal(await entry('dose').inputValue(),'3500');assert.ok(await entry('dose').getAttribute('readonly')!==null);
 await page.getByRole('button',{name:'Conferir cálculos',exact:true}).click();await page.locator('#audit-area').fill('0.98');
 const auditRow=page.locator('#audit-table tbody tr').nth(disperse);assert.equal(await auditRow.locator('td').nth(10).innerText(),'3430');assert.equal(await auditRow.locator('td').nth(11).innerText(),'3.43');assert.equal(await auditRow.locator('td').nth(7).innerText(),'875');
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar conferência',exact:true}).click();const download=await downloadPromise,chunks=[];for await(const chunk of await download.createReadStream())chunks.push(chunk);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.concat(chunks));assert.equal(workbook.worksheets[0].rowCount,171);assert.equal(workbook.worksheets[0].getCell(disperse+2,12).value,3.43);
 await page.screenshot({path:'calculation-audit-desktop.png'});await page.setViewportSize({width:390,height:844});await page.evaluate(()=>applyPreferences({language:'en',theme:'dark'}));assert.equal(await page.getByRole('heading',{name:'Calculation review',exact:true}).count(),1);
 const bounds=await page.locator('#modal').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=390);await page.screenshot({path:'calculation-audit-mobile-dark.png'});await page.evaluate(()=>applyPreferences({language:'pt-BR',theme:'light'}));await page.setViewportSize({width:1440,height:960});await page.getByRole('button',{name:'Fechar',exact:true}).click();
 const saved=page.waitForResponse(r=>r.url().endsWith('/api/metrics')&&r.request().method()==='POST');await page.getByRole('button',{name:'Salvar métrica',exact:true}).click();assert.equal((await saved).status(),200);await page.waitForFunction(()=>metricDraft.version===2);
 assert.equal((await f.query('SELECT entries FROM metrics ORDER BY id')).rows[0].entries[disperse].dose,'3500');
 // A late response must not repaint a newly selected module.
 await page.evaluate(async()=>{clearApiCache();const a=navigate('stock');const b=navigate('products');await Promise.all([a,b]);});await page.getByRole('heading',{name:'Cadastro de produtos',exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'catalog-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('Catalogue, doses, lazy metric pickers, cache and navigation race passed');
}finally{await browser.close();await f.pg.close()}


