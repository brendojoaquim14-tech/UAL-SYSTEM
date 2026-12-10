import chromium from '@sparticuz/chromium';
import {chromium as playwright} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import ExcelJS from 'exceljs';
import {setup} from './profiles-fixture.mjs';

const f=await setup(),json=async(path,body)=>{const r=await f.request(path,{body,cookie:f.cookies.admin});assert.equal(r.status,200,await r.clone().text());return r.json()};
const browser=await playwright.launch({executablePath:await chromium.executablePath(),args:chromium.args,headless:true});
const context=await browser.newContext({viewport:{width:1720,height:1000}}),errors=[],queries=[];
const [cookieName,...cookieValue]=f.cookies.admin.split('=');await context.addCookies([{name:cookieName,value:cookieValue.join('='),url:'http://ual.test'}]);
await context.route('http://ual.test/**',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(url.pathname==='/api/purchase-planning')queries.push(url.search);
 if(['/logo.jpg','/ual-sidebar-brand.png'].includes(url.pathname))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><text y="30">UAL</text></svg>'});
 const response=await f.api.fetch(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.method()==='POST'?{body:req.postData()}:{})}),{DB:f.db});
 await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
});
const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
try{
 await json('stock',{productId:1,version:0,unit:'L',quantity:5,notes:'Contagem para teste'});
 const dates=['2026-09-23','2026-09-30','2026-12-30','2027-01-01','2027-01-04','2027-09-30'];
 for(const [i,date] of dates.entries())await f.query('INSERT INTO apps(id,data,actor,schedule) VALUES($1,$2,$3,$4)',[i+1,JSON.stringify([date,'1','1','Admin','','2027.'+(i===5?'2':'1'),'Não realizado']),'admin',JSON.stringify({dose:(i+1)*1000,unit:'ml',areaHa:1})]);
 await page.goto('http://ual.test');await page.locator('#ui-theme').waitFor();await page.evaluate(()=>navigate('inventory'));await page.locator('#inventory-week-from:not([disabled])').waitFor();
 assert.equal(await page.locator('#inventory-cycle,[data-inventory-tab]').count(),0);
 assert.equal(await page.locator('.inventory-title').textContent(),'Necessidade × Estoque');
 assert.equal(await page.locator('.week-picker,[data-purchase-week]').count(),0);
 assert.equal(await page.locator('#inventory-export.excel-export svg').count(),1);
 assert.match(await page.locator('.field-summary').textContent(),/6 semana/);
 const totals=()=>page.locator('.purchase-results tbody tr').first().locator('td').allTextContents();
 assert.equal((await totals())[5],'21');
 await page.fill('#inventory-week-from','40');
 assert.match(await page.locator('.field-summary').textContent(),/Semana 40\/2026 em diante.*5 semana/);
 await page.locator('#inventory-week-from').press('Tab');assert.equal(await page.locator('#inventory-week-from').inputValue(),'40/2026');
 let values=await totals();assert.equal(values[5],'20');assert.equal(values[6],'5');assert.equal(values[8],'15');assert.match(values[2],/2027\.2/);
 await page.check('#purchase-select-all');assert.match(await page.locator('#purchase-subtotal').textContent(),/necessidade 20 \/ comprar 15/);
 const downloadPromise=page.waitForEvent('download');await page.click('#inventory-export');const download=await downloadPromise,book=new ExcelJS.Workbook();await book.xlsx.readFile(await download.path());assert.equal(book.worksheets[0].getRow(2).getCell(5).value,20);
 await page.fill('#inventory-week-from','41/2026');assert.equal((await totals())[5],'18');
 await page.fill('#inventory-week-from','40/2027');assert.equal((await totals())[5],'6');assert.match(await page.locator('.field-summary').textContent(),/1 semana/);
 await page.fill('#inventory-week-from','53/2027');assert.equal(await page.locator('.purchase-results tbody tr').count(),0);assert.match(await page.locator('.field-summary').textContent(),/0 semana/);
 await page.fill('#inventory-week-from','40/2026');await page.fill('#inventory-search','inexistente');assert.equal(await page.locator('.purchase-results tbody tr').count(),0);await page.fill('#inventory-search','');
 for(const invalid of ['54','0','40/202','semana errada']){await page.fill('#inventory-week-from',invalid);assert.equal(await page.locator('#inventory-export').isDisabled(),true);assert.equal(await page.locator('.purchase-results tbody tr').count(),0);assert.match(await page.locator('#inventory-result').textContent(),/Digite uma semana válida/);}
 await page.fill('#inventory-week-from','');assert.equal((await totals())[5],'21');assert.equal(await page.locator('#inventory-export').isDisabled(),false);
 await page.fill('#inventory-week-from','40/2026');await page.evaluate(()=>navigate('home'));await page.evaluate(()=>navigate('inventory'));await page.locator('#inventory-week-from:not([disabled])').waitFor();assert.equal(await page.locator('#inventory-week-from').inputValue(),'40/2026');assert.equal((await totals())[5],'20');
 mkdirSync(new URL('../test-output',import.meta.url),{recursive:true});await page.screenshot({path:new URL('../test-output/inventory-week-range.png',import.meta.url).pathname});
 const panel=await page.locator('.field-panel').boundingBox(),grid=await page.locator('.field-scroll').boundingBox();assert.ok(grid.x-panel.x<40);assert.ok(grid.width>panel.width-70);
 await page.setViewportSize({width:390,height:844});const button=await page.locator('#inventory-export').boundingBox();assert.ok(button.x+button.width<=390);assert.equal(await page.locator('.week-picker').count(),0);
 assert.ok(queries.length>0&&queries.every(query=>query===''));assert.deepEqual(errors,[]);
 console.log('PASS: inclusive week range, year rollover, all periods, empty weeks, totals, subtotal, XLSX export, search, typed weeks, invalid inputs, navigation, full-width results, mobile toolbar and no week sidebar.');
}finally{await browser.close();await f.pg.close()}
