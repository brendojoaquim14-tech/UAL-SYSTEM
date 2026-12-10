import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
function setup(){
 const node=()=>({attrs:{},setAttribute(k,v){this.attrs[k]=v},disabled:false});
 const theme=node(),appearance=node(),language=node(),help=node(),logo=node(),zoom=node(),feedback=node();
 const elements={'#ui-theme':theme,'#ui-sidebar-style':appearance,'#ui-language':language,'#ui-help':help,'#preference-feedback':feedback};
 const doc={documentElement:{dataset:{}},body:{},querySelector:s=>elements[s]||null,querySelectorAll:s=>s==='aside .sidebar-logo,#brand-viewer>img'?[logo,zoom]:s==='#ui-language,#ui-theme,#ui-sidebar-style'?[language,theme,appearance]:[],createTreeWalker:()=>({nextNode:()=>null})};
 const context=vm.createContext({document:doc,UI_DICTIONARY:{},MutationObserver:class{observe(){}},window:{alert(){},confirm(){}},NodeFilter:{SHOW_TEXT:4},queueMicrotask,me:{},api:async()=>{throw Error('not set')}});
 vm.runInContext(readFileSync(new URL('../public/experience.js',import.meta.url),'utf8'),context);
 vm.runInContext('translateUi=()=>{}',context);
 return {context,doc,logo,zoom,theme,appearance,language};
}
test('sidebar appearance is independent of theme and restores the matching brand',()=>{
 const f=setup(),run=s=>vm.runInContext(s,f.context);
 run('applyPreferences({theme:"dark",sidebarStyle:"classic"})');
 assert.equal(f.doc.documentElement.dataset.theme,'dark');assert.equal(f.doc.documentElement.dataset.sidebarStyle,'classic');
 assert.equal(f.appearance.attrs['aria-checked'],'true');assert.equal(f.logo.attrs.src,'/ual-sidebar-brand.png');assert.equal(f.zoom.attrs.src,f.logo.attrs.src);
 run('bindHeaderControls()');assert.equal(f.logo.attrs.width,'1515');
 run('applyPreferences({theme:"dark",sidebarStyle:"brand"})');assert.equal(f.doc.documentElement.dataset.theme,'dark');assert.equal(f.appearance.attrs['aria-checked'],'false');assert.equal(f.logo.attrs.src,'/ual-grapes-white.svg');assert.equal(f.zoom.attrs.width,'101');
 run('applyPreferences(undefined)');assert.equal(f.doc.documentElement.dataset.sidebarStyle,'classic');assert.equal(f.doc.documentElement.dataset.theme,'light');
 const html=run('headerControls()');assert.ok(html.indexOf('id="ui-theme"')<html.indexOf('id="ui-sidebar-style"'));assert.ok(html.includes('Visual anterior'));
});
test('appearance save persists response, prevents duplicate updates and rolls back failed saves',async()=>{
 const f=setup(),run=s=>vm.runInContext(s,f.context);
 run('applyPreferences({theme:"dark",sidebarStyle:"brand"})');
 let resolve;const pending=new Promise(r=>resolve=r);f.context.api=()=>pending;
 const saving=run('savePreference({sidebarStyle:"classic"})');assert.equal(f.appearance.disabled,true);assert.equal(f.doc.documentElement.dataset.sidebarStyle,'classic');
 await run('savePreference({theme:"light"})');assert.equal(f.doc.documentElement.dataset.theme,'dark');
 resolve({theme:'dark',language:'pt-BR',sidebarStyle:'classic'});await saving;assert.equal(f.appearance.disabled,false);assert.equal(f.context.me.preferences.sidebarStyle,'classic');
 f.context.api=async()=>{throw Error('Failed')};await run('savePreference({sidebarStyle:"brand"})');assert.equal(f.doc.documentElement.dataset.sidebarStyle,'classic');assert.equal(f.appearance.attrs['aria-checked'],'true');assert.equal(f.zoom.attrs.src,'/ual-sidebar-brand.png');assert.equal(f.appearance.disabled,false);
});
