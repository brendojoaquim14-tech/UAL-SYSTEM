let userPreferences={language:'pt-BR',theme:'light',sidebarStyle:'classic'},preferenceSaving=false,helpMode='current',helpModule='',helpTicket=0,helpTimer;
const originalUi=new WeakMap(),originalAttributes=new WeakMap();
const patternTranslations=Object.entries(UI_DICTIONARY).filter(([key])=>key.includes('{0}')).map(([key,value])=>({pattern:new RegExp('^'+key.split(/(\{\d+\})/).map(s=>/^\{\d+\}$/.test(s)?'(.*?)':s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('')+'$'),value}));
function tr(value){
 const s=String(value??''),language=userPreferences.language;if(language==='pt-BR')return s;
 const locale=({en:0,es:1,it:2})[language]??0,found=UI_DICTIONARY[s];if(found)return found[locale];
 if(s.includes(' / ')){const parts=s.split(' / ');if(parts.every(p=>UI_DICTIONARY[p]||/^[\d.]+$/.test(p)))return parts.map(p=>UI_DICTIONARY[p]?.[locale]||p).join(' / ');}
 for(const {pattern,value}of patternTranslations){const m=s.match(pattern);if(m)return value[locale].replace(/\{(\d+)\}/g,(_,n)=>m[Number(n)+1]);}
 return s;
}
function registered(value){return '<span data-record>'+esc(value)+'</span>';}
function interfaceText(value){return '<span data-ui>'+esc(value)+'</span>';}
function translateUi(){
 const forbidden='script,style,textarea,input,pre,[data-record],option:not([data-ui]),.identity strong,.identity small,.avatar,.profile-item strong,.invoice-summary strong,#metric-source,#metric-parcel,.product-cell small';
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let node;
 while(node=walker.nextNode()){
  const parent=node.parentElement;if(!parent||parent.closest(forbidden)&&!parent.closest('[data-ui]'))continue;
  const current=node.nodeValue,old=originalUi.get(node),source=old&&current===old.rendered?old.source:current;
  const rendered=source.replace(/\S[\s\S]*\S|\S/,text=>tr(text));originalUi.set(node,{source,rendered});if(rendered!==current)node.nodeValue=rendered;
 }
 for(const el of document.querySelectorAll('[aria-label],[title],[placeholder]')){
  let originals=originalAttributes.get(el);if(!originals){originals={};originalAttributes.set(el,originals)}
  for(const attr of ['aria-label','title','placeholder'])if(el.hasAttribute(attr)){
   const current=el.getAttribute(attr),old=originals[attr],source=old&&old.rendered===current?old.source:current,rendered=tr(source);originals[attr]={source,rendered};if(current!==rendered)el.setAttribute(attr,rendered);
  }
 }
 document.documentElement.lang=userPreferences.language;document.title=tr('UAL | Portal Fitossanitário');
}
let translationQueued=false;
new MutationObserver(()=>{if(translationQueued)return;translationQueued=true;queueMicrotask(()=>{translationQueued=false;translateUi()})}).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','aria-label','placeholder']});
const nativeAlert=window.alert.bind(window),nativeConfirm=window.confirm.bind(window);
window.alert=message=>nativeAlert(tr(message));window.confirm=message=>nativeConfirm(tr(message));
function applyPreferences(preferences){
 userPreferences={language:['pt-BR','en','es','it'].includes(preferences?.language)?preferences.language:'pt-BR',theme:preferences?.theme==='dark'?'dark':'light',sidebarStyle:preferences?.sidebarStyle==='brand'?'brand':'classic'};
 document.documentElement.dataset.theme=userPreferences.theme;
 document.documentElement.dataset.sidebarStyle=userPreferences.sidebarStyle;
 syncSidebarBrand();
 const language=document.querySelector('#ui-language'),theme=document.querySelector('#ui-theme');
 if(language)language.value=userPreferences.language;if(theme)theme.setAttribute('aria-checked',String(userPreferences.theme==='dark'));
 const appearance=document.querySelector('#ui-sidebar-style');if(appearance)appearance.setAttribute('aria-checked',String(userPreferences.sidebarStyle==='classic'));
 translateUi();
}
function syncSidebarBrand(){
 const classic=userPreferences.sidebarStyle==='classic';
 for(const img of document.querySelectorAll('aside .sidebar-logo,#brand-viewer>img')){
  img.setAttribute('src',classic?'/ual-sidebar-brand.png':'/ual-grapes-white.svg');
  img.setAttribute('alt',classic?'UAL — Uruás Agrícola Ltda.':'UAL grapes');
  img.setAttribute('width',classic?'1515':'101');img.setAttribute('height',classic?'1038':'74');
 }
}
function headerControls(){return '<div class="header-controls" role="group" aria-label="Preferências e ajuda"><button type="button" id="ui-help" class="help-control" aria-label="Ajuda / FAQ" title="Ajuda desta tela" aria-haspopup="dialog">?</button><label class="language-control"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 7h14M5 17h14"/></svg><select id="ui-language" aria-label="Idioma"><option value="pt-BR">PT-BR</option><option value="en">EN</option><option value="es">ES</option><option value="it">IT</option></select><svg class="select-arrow" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4 3 3 3-3" fill="none" stroke="currentColor"/></svg></label><div class="appearance-controls"><label class="theme-control"><button type="button" id="ui-theme" role="switch" aria-checked="'+(userPreferences.theme==='dark')+'" aria-labelledby="ui-theme-label"><span></span></button><span id="ui-theme-label">Modo escuro</span></label><label class="theme-control"><button type="button" id="ui-sidebar-style" role="switch" aria-checked="'+(userPreferences.sidebarStyle==='classic')+'" aria-labelledby="ui-sidebar-style-label"><span></span></button><span id="ui-sidebar-style-label">Visual anterior</span></label></div><span id="preference-feedback" class="sr-only" role="status" aria-live="polite"></span></div>';}
function bindHeaderControls(){
 document.querySelector('#ui-help').onclick=()=>openHelp();
 const language=document.querySelector('#ui-language');language.value=userPreferences.language;language.onchange=()=>savePreference({language:language.value});
 document.querySelector('#ui-theme').onclick=()=>savePreference({theme:userPreferences.theme==='dark'?'light':'dark'});
 document.querySelector('#ui-sidebar-style').onclick=()=>savePreference({sidebarStyle:userPreferences.sidebarStyle==='classic'?'brand':'classic'});
 syncSidebarBrand();
 translateUi();
}
async function savePreference(change){
 if(preferenceSaving)return;preferenceSaving=true;const previous={...userPreferences};applyPreferences({...previous,...change});
 for(const control of document.querySelectorAll('#ui-language,#ui-theme,#ui-sidebar-style'))control.disabled=true;
 const report=message=>{const el=document.querySelector('#preference-feedback');if(el)el.textContent=tr(message)};report('Salvando preferências...');
 try{const saved=await api('preferences',change);me.preferences=saved;applyPreferences(saved);report('Preferências salvas.');if(document.querySelector('#help-modal')?.open)await loadHelp();}
 catch(error){applyPreferences(previous);report(error.message||'Não foi possível salvar suas preferências.');window.alert(error.message||'Não foi possível salvar suas preferências.');}
 finally{preferenceSaving=false;for(const control of document.querySelectorAll('#ui-language,#ui-theme,#ui-sidebar-style'))control.disabled=false;}
}
function helpCurrentModule(){return view==='prunings'?'areas':view==='none'?'portal':view;}
function openHelp(){
 let dialog=document.querySelector('#help-modal');if(!dialog){dialog=document.createElement('dialog');dialog.id='help-modal';dialog.setAttribute('aria-labelledby','help-title');document.body.append(dialog);dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();dialog.close()}});dialog.addEventListener('close',()=>{helpTicket++;clearTimeout(helpTimer);document.querySelector('#ui-help')?.focus()});}
 helpMode='current';helpModule=helpCurrentModule();
 dialog.innerHTML='<div class="help-heading"><h2 id="help-title">Ajuda / FAQ</h2><button type="button" id="close-help" aria-label="Fechar ajuda">×</button></div><div class="help-tabs"><button type="button" id="help-current" aria-pressed="true">Nesta tela</button><button type="button" id="help-centre" aria-pressed="false">Central de Ajuda</button></div><div class="help-search"><label>Pesquisar na ajuda<input id="help-query" type="search" maxlength="150" placeholder="Pesquisar orientações..."></label><label id="help-module-label" hidden>Módulo<select id="help-module" aria-label="Módulo"></select></label></div><div id="help-results" aria-live="polite"></div>';
 document.querySelector('#close-help').onclick=()=>dialog.close();
 document.querySelector('#help-current').onclick=()=>{helpMode='current';helpModule=helpCurrentModule();document.querySelector('#help-module-label').hidden=true;loadHelp()};
 document.querySelector('#help-centre').onclick=()=>{helpMode='all';helpModule='';document.querySelector('#help-module-label').hidden=false;loadHelp()};
 document.querySelector('#help-module').onchange=e=>{helpModule=e.target.value;loadHelp()};
 document.querySelector('#help-query').oninput=()=>{clearTimeout(helpTimer);helpTimer=setTimeout(loadHelp,180)};
 dialog.showModal();document.querySelector('#help-query').focus();translateUi();loadHelp();
}
async function loadHelp(){
 const ticket=++helpTicket,dialog=document.querySelector('#help-modal'),results=document.querySelector('#help-results');if(!dialog?.open)return;
 const search=document.querySelector('#help-query').value;results.innerHTML='<p role="status">'+esc(tr('Carregando…'))+'</p>';
 document.querySelector('#help-current').setAttribute('aria-pressed',String(helpMode==='current'));document.querySelector('#help-centre').setAttribute('aria-pressed',String(helpMode==='all'));
 try{
  const params=new URLSearchParams({language:userPreferences.language,module:helpModule,q:search}),data=await api('help?'+params);
  if(ticket!==helpTicket||!dialog.open)return;
  document.querySelector('#help-module').innerHTML='<option value="">'+esc(tr('Todos os módulos'))+'</option>'+data.modules.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.label)+'</option>').join('');document.querySelector('#help-module').value=helpModule;
  results.innerHTML=data.articles.length?data.articles.map(a=>'<article class="help-article" data-record><small>'+esc(a.moduleLabel)+'</small><h3>'+esc(a.title)+'</h3><p>'+esc(a.body)+'</p></article>').join(''):'<p class="empty">'+esc(tr('Nenhuma orientação encontrada.'))+'</p>';
 }catch(error){if(ticket!==helpTicket||!dialog.open)return;document.querySelector('#help-module').innerHTML='';results.innerHTML='<p class="error">'+esc(tr(error.message))+'</p>';}
}


/* One upper scrollbar per list, including lists rebuilt by filters and dialogs. */
(()=>{
 const bindings=new Map();let queued=false;
 function refresh(){
  queued=false;
  for(const [table,b] of bindings)if(!table.isConnected||!b.body.contains(table)){b.resize.disconnect();b.top.remove();b.body.removeEventListener('scroll',b.syncBody);bindings.delete(table);}
  for(const table of document.querySelectorAll('#content table,dialog table')){
   if(bindings.has(table))continue;
   let body=table.parentElement;
   while(body&&body!==document.body&&!/auto|scroll/.test(getComputedStyle(body).overflowX))body=body.parentElement;
   if(!body||body===document.body){body=document.createElement('div');body.className='universal-list-scroll';table.before(body);body.append(table);}
   if(body.previousElementSibling?.classList.contains('top-scroll'))continue;
   if([...bindings.values()].some(b=>b.body===body))continue;
   const top=document.createElement('div'),spacer=document.createElement('div');top.className='top-scroll universal-top-scroll';top.tabIndex=0;top.setAttribute('role','region');top.setAttribute('aria-label','Rolagem horizontal superior da listagem');top.append(spacer);body.before(top);
   const syncBody=()=>{if(top.scrollLeft!==body.scrollLeft)top.scrollLeft=body.scrollLeft};
   top.addEventListener('scroll',()=>{if(body.scrollLeft!==top.scrollLeft)body.scrollLeft=top.scrollLeft},{passive:true});
   body.addEventListener('scroll',syncBody,{passive:true});
   const size=()=>{spacer.style.width=body.scrollWidth+'px';top.hidden=body.scrollWidth<=body.clientWidth+1;const style=getComputedStyle(body);top.style.width=body.clientWidth+'px';top.style.marginLeft=style.marginLeft;top.style.marginRight=style.marginRight;syncBody()};
   const resize=new ResizeObserver(size);resize.observe(body);resize.observe(table);bindings.set(table,{body,top,resize,syncBody});size();
  }
 }
 function queue(){if(!queued){queued=true;requestAnimationFrame(refresh)}}
 new MutationObserver(queue).observe(document.body,{childList:true,subtree:true});
 queue();
})();
