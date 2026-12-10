import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
function ui(){
 const dom=new JSDOM(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),{url:'http://localhost',runScripts:'outside-only'}),w=dom.window,context=dom.getInternalVMContext();w.structuredClone=structuredClone;w.ResizeObserver=class{observe(){}disconnect(){}};w.alert=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 const run=s=>vm.runInContext(s,context);for(const script of w.document.querySelectorAll('script:not([src]):not([type="module"])'))run(script.textContent);
 for(const name of ['operations','schedules','field-views','fiscal'])run(readFileSync(new URL('../public/'+name+'.js',import.meta.url),'utf8'));
 const sent=[],parties=[{id:1,document:'28609966000140',name:'Cliente',customer:true,data:{}}],products=[{id:1,issuer:'32565444000160',source_code:'001',name:'Uva',kind:'produto',unit:'CX'}];
 context.stubApi=async(path,body)=>{sent.push({path,body});if(body)return {id:1};if(path.startsWith('fiscal-list'))return {total:1,cents:12345,page:0,sync:{},rows:[{id:1,document:{number:'333',series:'1',issued:'2026-12-01',supplierName:'<script>bad()</script>',supplierDocument:'11222333000181',totalCents:12345},complete:true}]};if(path==='fiscal-parties')return parties;if(path==='fiscal-products')return products;if(path==='fiscal-stock-options')return [];if(path==='fiscal-certificate')return null;if(path==='fiscal-numbering')return {series:1,next_number:1000,version:1};if(path==='fiscal-drafts')return [];throw Error(path)};
 run("api=stubApi;me={system_admin:true};view='fiscal';root.innerHTML='<main id=\"content\"></main>';navigate=async next=>{view=next;await fiscalPage()}");return {dom,w,run,sent};
}
test('central page selection, catalogs without stock link, numbering and drafts submit through real DOM forms',async()=>{
 const f=ui(),q=s=>f.w.document.querySelector(s);
 try{
  const RealDate=f.w.Date;f.w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2027-01-01T01:30:00Z']));}};
  await f.run('fiscalPage()');assert.equal(q('#fiscal-result script'),null);assert.match(q('#fiscal-result').textContent,/123,45/);const cb=q('[data-fiscal-select]');cb.checked=true;cb.onchange();assert.match(q('#fiscal-subtotal').textContent,/1 selecionadas/);
  assert.equal(q('#fiscal-from').value,'2026-01-01');assert.equal(q('#fiscal-to').value,'2026-12-31');assert.ok(f.sent.some(r=>r.path.includes('from=2026-01-01&to=2026-12-31')));assert.ok(q('.fiscal-list-footer #fiscal-export svg'));assert.ok(!q('#fiscal-result').textContent.includes('Resumos podem depender'));
  q('#fiscal-from').value='';q('#fiscal-from').onchange({target:q('#fiscal-from')});await new Promise(resolve=>setTimeout(resolve,0));assert.equal(q('#fiscal-from').value,'');assert.equal(q('#fiscal-to').value,'2026-12-31');
  f.run("view='fiscalproducts'");await f.run('fiscalEditCatalog(null,true)');assert.equal(q('[name="stock_product_id"]').required,false);for(const [key,value]of Object.entries({source_code:'002',name:'Nova uva',unit:'CX',kind:'produto'}))q('[name="'+key+'"]').value=value;const form=q('#modal form');assert.equal(form.checkValidity(),true);await form.onsubmit({preventDefault(){}});assert.equal(f.sent.find(x=>x.path==='fiscal-products'&&x.body).body.stock_product_id,'');
  f.run("view='fiscalsettings'");await f.run('fiscalPage()');assert.equal(q('#fiscal-numbering [name="nextNumber"]').value,'1000');assert.equal(q('#fiscal-certificate [name="password"]').type,'password');await q('#fiscal-numbering').onsubmit({preventDefault(){}});assert.deepEqual(f.sent.find(x=>x.path==='fiscal-numbering'&&x.body).body.nextNumber,1000);
  f.run("view='fiscalemit'");await f.run('fiscalDraft()');q('[name="customerId"]').value='1';q('[name="nature"]').value='Remessa';q('#fiscal-draft-add').onclick();for(const [key,value]of Object.entries({productId:'1',quantity:'1140',unitPrice:'72',cfop:'5901'})){const input=q('[data-field="'+key+'"]');input.value=value;input.onchange()}assert.match(q('#fiscal-draft-total').textContent,/82\.080,00/);await q('#fiscal-draft').onsubmit({preventDefault(){}});const draft=f.sent.find(x=>x.path==='fiscal-drafts'&&x.body).body.document;assert.equal(draft.customerId,1);assert.equal(draft.items[0].quantity,'1140');
 }finally{f.dom.window.close()}
});
