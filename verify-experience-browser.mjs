import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ExcelJS from 'exceljs';
import {setup} from './tests/profiles-fixture.mjs';
const f=await setup(),browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
const errors=[],requests=[];let failPreference=false;
const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
await context.route('http://ual.test/**',async route=>{
 const req=route.request(),path=new URL(req.url()).pathname;requests.push(path);
 if(failPreference&&path==='/api/preferences'&&req.method()==='POST'){failPreference=false;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Não foi possível salvar suas preferências.'})});}
 const response=await f.api.fetch(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.method()==='POST'?{body:req.postData()}: {})}),{DB:f.db});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
async function login(name){await page.goto('http://ual.test');await page.locator('[name="name"]').fill(name);await page.locator('[name="pass"]').fill('Teste-123!');await page.locator('.login button.primary').click();await page.locator('.dashboard-cards').waitFor();}
async function preferences(language,theme){if(language){await page.locator('#ui-language').selectOption(language);await page.waitForFunction(()=>!preferenceSaving);}if(theme&&(await page.locator('#ui-theme').getAttribute('aria-checked')==='true')!==(theme==='dark')){await page.locator('#ui-theme').click();await page.waitForFunction(()=>!preferenceSaving);}await page.waitForTimeout(25);}
try{
 // Deliberately use a name equal to a translatable UI word; it must remain data.
 await f.query('UPDATE products SET data=$1 WHERE id=1',[JSON.stringify(['Salvar',...Array(18).fill('')])]);
 await login('admin');assert.equal(await page.locator('.top').getByText('Atualizar',{exact:true}).count(),0);assert.equal(await page.locator('.top').getByText('Uruás Agrícola Ltda.',{exact:true}).count(),0);
 await preferences('en','dark');assert.equal(await page.locator('html').getAttribute('lang'),'en');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
 assert.equal(await page.locator('#ui-theme-label').textContent(),'Dark mode');
 await page.evaluate(()=>navigate('products'));await page.getByRole('heading',{name:'Product register',exact:true}).waitFor();assert.equal(await page.getByRole('cell',{name:'Salvar',exact:true}).count(),1);
 await page.getByRole('button',{name:'View doses',exact:true}).click();await page.getByRole('heading',{name:'Salvar — doses',exact:true}).waitFor();
 await page.getByRole('button',{name:'New dose',exact:true}).click();assert.equal(await page.locator('#modal [name="0"]').inputValue(),'Salvar');await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.locator('#ui-help').click();await page.getByRole('heading',{name:'Parent product and doses',exact:true}).waitFor();await page.getByRole('button',{name:'Help centre',exact:true}).click();await page.locator('#help-query').fill('XML');await page.getByRole('heading',{name:'Import, map and confirm XML',exact:true}).waitFor();
 await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement===document.querySelector('#ui-help'));
 // Export styling remains independent of the selected screen theme.
 const downloading=page.waitForEvent('download');await page.locator('[data-act="xlsx"]').click();const download=await downloading;
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(readFileSync(await download.path()));assert.equal(workbook.worksheets[0].getCell('A1').fill.fgColor.argb,'FFB52B3D');assert.ok(!workbook.worksheets[0].getCell('A2').fill?.fgColor);
 // Every module uses the same localized shell and keeps the theme while navigating.
 const titles={areas:'Area register',apps:'Crop protection',metrics:'Crop protection schedules',stock:'Product inventory',planning:'Weekly product requirements',invoices:'Incoming invoices',payables:'Accounts payable',users:'Users and permissions',profiles:'Access profiles',audit:'Change log'};
 for(const [module,title]of Object.entries(titles)){
  await page.evaluate(module=>navigate(module),module);await page.locator('#content h1').waitFor();
  assert.equal(await page.locator('#content h1').textContent(),title,module);assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
 }
 await page.evaluate(()=>navigate('products'));await page.getByRole('button',{name:'View doses',exact:true}).click();
 await page.screenshot({path:'header-dark-desktop.png',fullPage:true});
 for(const width of [390,320]){await page.setViewportSize({width,height:900});const box=await page.locator('.header-controls').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);const children=await page.locator('.header-controls>.help-control,.header-controls>.language-control,.header-controls>.theme-control').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return r.y+r.height/2}));assert.ok(Math.max(...children)-Math.min(...children)<2);}
 await page.screenshot({path:'header-dark-mobile.png',fullPage:true});
 await page.emulateMedia({media:'print'});const printed=await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);assert.equal(printed,'rgb(255, 255, 255)');await page.emulateMedia({media:'screen'});
 await page.reload();await page.locator('.dashboard-cards').waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.equal(await page.locator('#ui-language').inputValue(),'en');
 await preferences('it');assert.equal(await page.locator('html').getAttribute('lang'),'it');assert.equal(await page.locator('#ui-theme-label').textContent(),'Modalità scura');
 const italianTitles={products:'Anagrafica prodotti',areas:'Anagrafica aree',apps:'Fitosanitario',metrics:'Programmi fitosanitari',stock:'Magazzino prodotti',planning:'Fabbisogno di prodotti per settimana',invoices:'Fatture fiscali in entrata',payables:'Conti da pagare',users:'Utenti e permessi',profiles:'Profili di accesso',audit:'Registro modifiche'};
 for(const [module,title]of Object.entries(italianTitles)){await page.evaluate(module=>navigate(module),module);await page.getByRole('heading',{name:title,exact:true}).waitFor();}
 await page.evaluate(()=>navigate('products'));assert.equal(await page.getByRole('cell',{name:'Salvar',exact:true}).count(),1);assert.equal(await page.locator('#content>.panel>.operation-note').count(),0);
 await page.locator('#ui-help').click();await page.getByRole('heading',{name:'Prodotto principale e dosi',exact:true}).waitFor();await page.keyboard.press('Escape');
 await page.reload();await page.locator('.dashboard-cards').waitFor();assert.equal(await page.locator('#ui-language').inputValue(),'it');
 await page.screenshot({path:'italian-interface.png'});
 await page.locator('[data-act="logout"]').click();await page.locator('.login').waitFor();await login('admin');assert.equal(await page.locator('#ui-language').inputValue(),'it');
 await page.locator('[data-act="logout"]').click();await page.locator('.login').waitFor();await login('consulta');assert.equal(await page.locator('html').getAttribute('data-theme'),'light');assert.equal(await page.locator('#ui-language').inputValue(),'pt-BR');
 await preferences('es');await page.evaluate(()=>navigate('products'));await page.getByRole('heading',{name:'Registro de productos',exact:true}).waitFor();assert.equal(await page.getByRole('cell',{name:'Salvar',exact:true}).count(),1);
 await page.locator('#ui-help').click();await page.getByRole('heading',{name:'Producto principal y dosis',exact:true}).waitFor();await page.getByRole('button',{name:'Centro de ayuda',exact:true}).click();await page.locator('#help-query').fill('XML');await page.getByText('No se encontraron orientaciones.',{exact:true}).waitFor();assert.ok(!(await page.locator('#help-module').innerText()).includes('Facturas'));
 await page.keyboard.press('Escape');failPreference=true;await page.locator('#ui-theme').click();await page.waitForFunction(()=>!preferenceSaving);assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
 await page.setViewportSize({width:1440,height:1000});await preferences('pt-BR');await page.screenshot({path:'header-light-desktop.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('Header, EN/ES translation, protected data, help permissions, account persistence, mobile, print, focus and save failure passed');
}finally{await browser.close();await f.pg.close()}

