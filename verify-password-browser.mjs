import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setup} from './tests/profiles-fixture.mjs';
const f=await setup(),browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--single-process']}),context=await browser.newContext({viewport:{width:1280,height:900}}),errors=[];
await context.route('http://ual.test/**',async route=>{const req=route.request(),url=new URL(req.url());if(['/logo.jpg','/ual-sidebar-brand.png'].includes(url.pathname))return route.fulfill({contentType:'image/png',body:readFileSync(new URL('./public/ual-sidebar-brand.png',import.meta.url))});const r=await f.api.fetch(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.method()==='POST'?{body:req.postData()}: {})}),{DB:f.db});await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
async function login(name,pass){await page.locator('.login [name=name]').fill(name);await page.locator('.login [name=pass]').fill(pass);await page.locator('.login .primary').click();}
try{
 await page.goto('http://ual.test');await login('ADMIN','Teste-123!');await page.locator('.dashboard-cards').waitFor();
 await page.evaluate(()=>navigate('users'));await page.locator('[data-act=add]').click();const form=page.locator('#modal form');await form.locator('[name=name]').fill('Brendo');await form.locator('[name=profile_id]').selectOption({label:'Administrador'});await form.locator('[name=pass]').fill('Temporaria-123!');await form.locator('[name=must_change_password]').check();
 await page.screenshot({path:new URL('./user-password-option.png',import.meta.url).pathname});await form.locator('[type=submit]').click();await page.locator('#modal[open]').waitFor({state:'hidden'});await page.locator('#table').getByText('Brendo',{exact:true}).waitFor();
 await page.locator('[data-act=logout]').click();await page.locator('.login').waitFor();await login('bReNdO','Temporaria-123!');await page.locator('#required-password-form').waitFor();assert.equal(await page.locator('aside').count(),0);
 assert.equal(await page.evaluate(async()=> (await fetch('/api/dashboard')).status),403);
 await page.reload();await page.locator('#required-password-form').waitFor();await page.locator('[name=old]').fill('Temporaria-123!');await page.locator('[name=pass]').fill('Temporaria-123!');await page.locator('[name=confirm]').fill('Temporaria-123!');await page.locator('[type=submit]').click();await page.getByText('Escolha uma senha diferente da senha atual.',{exact:true}).waitFor();
 await page.locator('[name=pass]').fill('Definitiva-456!');await page.locator('[name=confirm]').fill('Diferente-456!');await page.locator('[type=submit]').click();await page.getByText('A confirmação da nova senha não confere.',{exact:true}).waitFor();
 await page.locator('[name=confirm]').fill('Definitiva-456!');await page.screenshot({path:new URL('./required-password-preview.png',import.meta.url).pathname});await page.locator('[type=submit]').click();await page.locator('.dashboard-cards').waitFor();
 await page.locator('[data-act=logout]').click();await page.locator('.login').waitFor();await login('BRENDO','Temporaria-123!');await page.getByText('Usuário ou senha incorretos.',{exact:true}).waitFor();await login('brendo','Definitiva-456!');await page.locator('.dashboard-cards').waitFor();assert.equal(await page.locator('#required-password-form').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS: checkbox, uppercase/lowercase login, mandatory password change after reload, API blocking, confirmation, password replacement and subsequent normal access.');
}finally{await browser.close();await f.pg.close();}
