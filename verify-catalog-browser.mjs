import {chromium} from 'playwright-core';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setup} from './tests/profiles-fixture.mjs';
import {initializeFamilies} from './src/product-families.mjs';
import {seedReferenceMetric} from './src/metric-seed.mjs';
const f=await setup(),seed=JSON.parse(readFileSync('data/seed.json','utf8'));
await f.query('DELETE FROM products');
for(const [i,data]of seed.products.entries())await f.query('INSERT INTO products(id,data) VALUES($1,$2)',[i+1,JSON.stringify(data)]);
await f.query('BEGIN');await initializeFamilies({query:f.query});await seedReferenceMetric({query:f.query});await f.query('COMMIT');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:1440,height:960}}),errors=[],calls=[];let delay=0;
await context.route('http://ual.test/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;
 if(path.startsWith('/api/')){calls.push(path);if(delay)await new Promise(r=>setTimeout(r,delay));const response=await f.api.fetch(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.method()==='POST'?{body:req.postData()}: {})}),{DB:f.db});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});}
 const file=path==='/'?'public/index.html':path==='/operations.js'?'public/operations.js':null;
 return file?route.fulfill({contentType:file.endsWith('.js')?'text/javascript':'text/html',body:readFileSync(file,'utf8')}):route.fulfill({status:404,body:''});});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://ual.test');await page.getByLabel('Usuário',{exact:true}).fill('admin');await page.getByLabel('Senha',{exact:true}).fill('Teste-123!');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.locator('.dashboard-cards').waitFor();
 delay=200;
 await page.evaluate(()=>navigate('products'));await page.getByRole('heading',{name:'Cadastro de produtos',exact:true}).waitFor();
 await page.locator('#query').fill('Disperse');assert.equal(await page.locator('#table tbody tr').count(),1);
 await page.getByRole('button',{name:'Ver doses',exact:true}).click();assert.equal(await page.locator('#table tbody tr').count(),4);
 for(const c of ['0001.1','0001.2','0001.3','0001.4'])assert.equal(await page.getByRole('cell',{name:c,exact:true}).count(),1);
 await page.screenshot({path:'catalog-doses-desktop.png',fullPage:true});
 await page.getByRole('button',{name:'Nova dose',exact:true}).click();assert.equal(await page.locator('input[name="0"]').inputValue(),'Disperse');assert.equal(await page.locator('input[name="0"]').getAttribute('readonly'),'');
 await page.locator('input[name="4"]').fill('75');assert.equal(await page.locator('input[name="13"]').inputValue(),'750');await page.getByRole('button',{name:'Salvar',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await page.getByRole('cell',{name:'0001.5',exact:true}).waitFor();
 await page.evaluate(()=>navigate('areas'));await page.getByRole('heading',{name:'Cadastro de áreas',exact:true}).waitFor();
 await page.evaluate(()=>navigate('products'));await page.getByRole('heading',{name:'Cadastro de produtos',exact:true}).waitFor();
 const before=calls.length;const t=await page.evaluate(async()=>{const t=performance.now();await navigate('areas');await navigate('products');return performance.now()-t});assert.equal(calls.length,before);console.log('Warm module switching: '+Math.round(t)+' ms, 0 network calls');
 await page.evaluate(()=>navigate('metrics'));await page.getByRole('heading',{name:'Métricas de fitossanitário',exact:true}).waitFor();assert.ok(await page.locator('#metric-rows tbody tr').count());assert.ok(await page.locator('#metric-rows option').count()<100);console.log('Metric initial options:',await page.locator('#metric-rows option').count());
 await page.screenshot({path:'metric-reference-desktop.png',fullPage:true});
 const p=page.locator('[data-field="productId"]').first();await p.focus();assert.ok(await p.locator('option').count()>500);
 // A late response must not repaint a newly selected module.
 await page.evaluate(async()=>{clearApiCache();const a=navigate('stock');const b=navigate('products');await Promise.all([a,b]);});await page.getByRole('heading',{name:'Cadastro de produtos',exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'catalog-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('Catalogue, doses, lazy metric pickers, cache and navigation race passed');
}finally{await browser.close();await f.pg.close()}
