function compactSupplier(name){return String(name??'').replace(/\bimporta[cç][aã]o\b/gi,'IMP').replace(/\bexporta[cç][aã]o\b/gi,'EXP');}
let appArea='',appCycle='',metricDraft=null,metricPage=0,invoicePage=0,invoiceTerm='',payablePage=0,payableTerm='',payableStatus='open',invoiceRequest=0;
titles.payables='Contas a pagar';titles.stock='Saldos e contagens';titles.planning='Necessidade semanal';
const currency=c=>(Number(c)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const todayLocal=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
const sectionTitle=(path,title)=>'<div class="titleline"><small>'+esc(path)+'</small><h1>'+esc(title)+'</h1></div>';
const miniTable=(headers,rows)=>'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
const cells=(values,ui=[])=>values.map((x,i)=>'<td '+(ui.includes(i)?'data-ui':'data-record')+'>'+esc(x)+'</td>').join('');
async function file64(file,max){if(!file||file.size>max)throw Error('Selecione um arquivo de até '+max/1000000+' MB.');return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Falha ao ler o arquivo.'));reader.readAsDataURL(file)});}
function appFilters(){
 const target=document.createElement('div');target.className='bar app-filters';target.innerHTML=select('app-area','Parcela / área',[['all','Todas as parcelas'],...db.areas.map(x=>[x.id,areaName(x.id)])],appArea||'all')+select('app-cycle','Ciclo',[['all','Todos os ciclos'],...Array.from(new Set([...cycles(),...db.apps.map(x=>x.data[5]).filter(Boolean)])).sort().map(x=>[x,x])],appCycle||'all');
 $('#query').closest('.bar').before(target);
 target.querySelector('[name="app-area"]').onchange=e=>{appArea=e.target.value==='all'?'':e.target.value;page=0;table()};
 target.querySelector('[name="app-cycle"]').onchange=e=>{appCycle=e.target.value==='all'?'':e.target.value;page=0;table()};
 if($('#generate-metric'))$('#generate-metric').onclick=generateMetricDialog;
}
function generateMetricDialog(){return newSchedule().catch(e=>alert(e.message));}
function blankMetric(){return {name:'',reference:'poda',source:'',parcel:'',active:true,entries:[]};}
function metricCalculationAudit(){
 modal.classList.remove('product-dialog');
 modal.classList.add('calculation-dialog');modal.addEventListener('close',()=>modal.classList.remove('calculation-dialog'),{once:true});
 modal.innerHTML='<div class="operation-form"><h2>Conferência dos cálculos</h2><p>Comparação com os valores registrados ou importados. Dose final = dose por hectare + dose por 100 L × calda ÷ 100. O preço deve corresponder a L, kg ou unidade.</p><label>Área para conferir (ha)<input id="audit-area" type="number" min="0.000001" step="any" value="1"></label><p id="audit-summary" role="status"></p><div id="audit-table"></div><div class="foot"><button type="button" id="audit-export" class="excel-export" aria-label="Exportar conferência (XLSX)" title="Exportar conferência (XLSX)"><svg viewBox="0 0 32 32" width="27" height="27" aria-hidden="true"><rect x="11" y="3" width="19" height="26" rx="2" fill="#21a366"/><path d="M18 3h10a2 2 0 0 1 2 2v11H18z" fill="#33c481"/><path d="M18 11h10M18 16h10M18 21h10M23 6v20" stroke="#fff" stroke-width="1.2" opacity=".7"/><rect x="2" y="8" width="18" height="18" rx="2" fill="#107c41"/><path d="m7 12 7 10m0-10L7 22" stroke="white" stroke-width="2.4"/></svg></button><button type="button" data-act="close">Fechar</button></div></div>';
 modal.showModal();let exported=[];
 const headers=['Produto / dose','DAP','Dose/ha','Dose/100L','Calda (L/ha)','Dose registrada / origem','Dose calculada / ha','Diferença da dose','Unid.','Área (ha)','Quantidade na área','Quantidade para estoque','Unidade de estoque','Preço / L, kg ou un','Custo calculado / ha','Custo na área','Custo de origem / ha','Diferença do custo','Conferência'];
 const money=value=>value===null?'Pendente':currency(Math.round(value*100));
 const sourceMoney=value=>{const text=String(value??'').replace(/[^\d,.-]/g,'');return text?doseCalculations.number(text.includes(',')?text.replace(/\./g,''):text):null};
 function renderAudit(){
  const area=$('#audit-area').value;let pending=0,differences=0,total=0;
  const rows=metricDraft.entries.map(e=>{
   const c=doseCalculations.calculateDose(e,area),source=doseCalculations.number(e.sourceDose),sourceCost=sourceMoney(e.sourceCost),delta=source!==null&&c.dose!==null?doseCalculations.round(c.dose-source):null,costDelta=sourceCost!==null&&c.costHa!==null?Math.round((c.costHa-sourceCost)*100)/100:null;
   let status=[];if(c.dose===null||c.stockQuantity===null||c.costTotal===null){pending++;status.push('Dados incompletos');}if(delta!==null&&Math.abs(delta)>0.000001||costDelta!==null&&Math.abs(costDelta)>=0.01){differences++;status.push('Divergência');}if(c.conflictingBases)status.push('Duas bases preenchidas: valores somados');if(source===null)status.push('Sem dose de origem');if(!status.length)status.push('Dose conferida');
   if(c.costTotal!==null)total+=c.costTotal;
   const product=db.products.find(p=>p.id===e.productId),label=product?product.product_code+' · '+product.data[0]:e.sourceProduct;
   return [label,e.dap??'',e.doseHa||'',e.dose100||'',e.volume||'',e.sourceDose??'',c.dose??'',delta??'',e.unit||'',area,c.quantity??'',c.stockQuantity??'',c.stockUnit,e.unitPrice??'',c.costHa??'',c.costTotal??'',e.sourceCost??'',costDelta??'',status.map(tr).join(' · ')];
  });
  exported=[headers,...rows];$('#audit-summary').textContent=rows.length+' itens · '+differences+' divergências · '+pending+' itens incompletos · '+tr(pending?'Custo parcial:':'Custo total:')+' '+money(total);
  $('#audit-table').innerHTML=miniTable(headers,rows.map(row=>'<tr>'+cells(row.map((v,i)=>[14,15].includes(i)?money(v===''?null:v):v),[18])+'</tr>'));
 }
 $('#audit-area').oninput=renderAudit;$('#audit-export').onclick=()=>exportXlsx('Conferencia de calculos',exported);renderAudit();
}
function newMetricRow(){return {id:crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''),dap:0,productId:null,sourceProduct:'',sourceCode:'',unit:'',volume:'',doseHa:'',dose100:'',dose:'',form:'',situation:'Obrigatório',notes:''};}
let metricSearch='';
function metricsPage(){
 metricDraft=null;
 $('#content').innerHTML='<section class="panel"><div class="bar"><input id="metric-search" type="search" placeholder="Pesquisar métrica" aria-label="Pesquisar métrica" value="'+esc(metricSearch)+'">'+(allowed('metrics.write')?'<button type="button" id="new-metric" class="primary">+Novo</button>':'')+'</div><div id="metric-list"></div></section>';
 function render(){const term=metricSearch.trim().toLocaleLowerCase(),rows=db.metrics.filter(m=>!term||[m.name,String(m.id)].some(v=>v.toLocaleLowerCase().includes(term)));
  $('#metric-list').innerHTML=miniTable(['Código','Métrica','Itens','Sem DAP','Situação','Ação'],rows.map(m=>'<tr>'+cells([code(m.id),m.name,m.entries.length,m.entries.filter(e=>!Number.isInteger(e.dap)).length,m.active?'Ativa':'Inativa'],[4])+'<td><button type="button" data-open-metric="'+m.id+'">'+(allowed('metrics.write')?'Editar':'Consultar')+'</button></td></tr>'))+(!rows.length?'<p class="empty">Nenhuma métrica encontrada.</p>':'');
 }
 $('#metric-search').oninput=e=>{metricSearch=e.target.value;render()};$('#metric-list').onclick=e=>{const button=e.target.closest('[data-open-metric]');if(button)openMetric(Number(button.dataset.openMetric))};if($('#new-metric'))$('#new-metric').onclick=()=>openMetric();render();
}
function openMetric(id){
 const found=id?db.metrics.find(m=>m.id===id):null;if(id&&!found)return;
 metricDraft=structuredClone(found||blankMetric());
 $('#content').innerHTML='<section class="panel"><div class="bar"><button type="button" id="metrics-back">Voltar para listagem</button></div><div id="metric-editor"></div></section>';$('#metrics-back').onclick=metricsPage;metricEditor();
}
function metricEditor(){
 const m=metricDraft,edit=allowed('metrics.write');m.reference='poda';
 for(const e of m.entries){const p=productIndex.get(e.productId)||db.products.find(p=>p.id===e.productId);if(e.sourceDose===undefined)e.sourceDose=String(e.dose??'');if(e.unitPrice===undefined)e.unitPrice=doseCalculations.cataloguePrice(p?.data);if(e.group===undefined)e.group=String(p?.data[11]||'');Object.assign(e,doseCalculations.normalizeMetricDose(e));}
 $('#metric-editor').innerHTML='<form id="metric-form" class="operation-form"><fieldset '+(!edit?'disabled':'')+' style="border:0;padding:0;min-width:0"><div class="metric-controls">'+input('name','Nome da métrica',m.name,'required maxlength="150"')+'<label class="check"><input name="active" type="checkbox" '+(m.active?'checked':'')+'>Métrica ativa</label></div><div id="metric-rows"></div><div class="operation-actions">'+(edit?'<button type="button" id="add-metric-row">Adicionar item</button>':'')+'</div></fieldset><div class="error" role="alert"></div><div class="foot"><button type="button" id="audit-metric">Conferir cálculos</button><small>Alterar a métrica não modifica aplicações já geradas.</small>'+(edit?'<button type="submit" class="primary">Salvar métrica</button>':'')+'</div></form>';
 metricRows();$('#audit-metric').onclick=metricCalculationAudit;if(!edit)return;
 $('#add-metric-row').onclick=()=>{m.entries.push({...newMetricRow(),group:''});metricRows(m.entries.length-1)};
 bindForm($('#metric-form'),async b=>{const saved=await api('metrics',{...m,name:b.name,reference:'poda',active:$('#metric-form [name="active"]').checked});await navigate('metrics');openMetric(saved.id);});
}
function metricRows(focusIndex){
 const m=metricDraft,container=$('#metric-rows'),previous=container.querySelector('.schedule-sheet'),scroll={top:previous?.scrollTop||0,left:previous?.scrollLeft||0};
 const inputCell=(e,idx,key,label,extra='')=>'<td><input aria-label="'+label+' item '+(idx+1)+'" data-entry="'+idx+'" data-field="'+key+'" '+extra+' value="'+esc(e[key]??'')+'"></td>';
 const rows=m.entries.map((e,idx)=>{
  Object.assign(e,doseCalculations.normalizeMetricDose(e));const product=productIndex.get(e.productId),d=product?.data||[];
  const plain=(v,attr='')=>'<td data-record '+attr+'>'+esc(v??'')+'</td>',calculated=doseCalculations.calculateDose(e);
  return '<tr class="'+sheetRowClass(e)+(!e.productId?' metric-missing':'')+'">'+
   plain('—')+inputCell(e,idx,'dap','DAP','type="number" step="1" min="-730" max="1460"')+plain(m.parcel)+plain(Number.isInteger(e.dap)?Math.floor(e.dap/7):'','data-sap-entry="'+idx+'"')+plain('—')+plain(product?.product_code||'','data-code-entry="'+idx+'"')+
   '<td class="product-cell"><select aria-label="Produto item '+(idx+1)+'" data-entry="'+idx+'" data-field="productId"><option data-ui value="">Selecione</option>'+(e.productId?'<option selected value="'+e.productId+'">'+esc(d[0]||e.sourceProduct)+'</option>':'')+'</select></td>'+inputCell(e,idx,'group','Grupo','maxlength="4000"')+plain(d[9],'data-class-entry="'+idx+'"')+plain(d[10],'data-target-entry="'+idx+'"')+
   inputCell(e,idx,'unit','Unid.','maxlength="20"')+inputCell(e,idx,'volume','Calda (L/ha)','inputmode="decimal"')+inputCell(e,idx,'doseHa','Dose/ha','inputmode="decimal"')+inputCell(e,idx,'dose100','Dose/100L','inputmode="decimal"')+inputCell(e,idx,'form','Forma','maxlength="4000"')+inputCell(e,idx,'dose','Dose final/ha','readonly')+
   '<td data-cost-entry="'+idx+'">'+(calculated.costHa==null?'':esc(currency(Math.round(calculated.costHa*100))))+'</td>'+inputCell(e,idx,'situation','Situação','maxlength="4000"')+'<td class="sheet-notes"><input aria-label="Observações item '+(idx+1)+'" data-entry="'+idx+'" data-field="notes" maxlength="4000" value="'+esc(e.notes||'')+'"></td>'+inputCell(e,idx,'unitPrice','Preço / L, kg ou un','inputmode="decimal"')+'<td><button type="button" data-remove-entry="'+idx+'" aria-label="Remover item '+(idx+1)+'">×</button><button type="button" data-duplicate-entry="'+idx+'" aria-label="Duplicar item '+(idx+1)+'">Duplicar</button></td></tr>';
 });
 container.innerHTML='<div class="metric-excel">'+sheetTable([...scheduleCols,'Preço / L, kg ou un','Ação'],rows)+'</div><div class="foot"><small>'+m.entries.length+' itens</small></div>';
 // One delegated handler per event, instead of a handler on every spreadsheet cell.
 container.onfocusin=event=>{const el=event.target;if(el.dataset.field!=='productId'||el.dataset.loaded)return;const selected=el.value;el.innerHTML='<option data-ui value="">Selecione</option>'+db.products.map(p=>'<option value="'+p.id+'">'+esc(doseLabel(p))+'</option>').join('');el.value=selected;el.dataset.loaded='true';};
 container.oninput=event=>{
  const el=event.target;if(el.dataset.entry===undefined)return;const idx=Number(el.dataset.entry),e=m.entries[idx],key=el.dataset.field;e[key]=key==='productId'?Number(el.value)||null:key==='dap'?(el.value===''?null:Number(el.value)):el.value;
  if(key==='productId'){
   const p=productIndex.get(e.productId),d=p?.data||[];
   Object.assign(e,{group:String(d[11]||'')});$('[data-entry="'+idx+'"][data-field="group"]').value=e.group;
   $('[data-code-entry="'+idx+'"]').textContent=p?.product_code||'';$('[data-class-entry="'+idx+'"]').textContent=d[9]||'';$('[data-target-entry="'+idx+'"]').textContent=d[10]||'';
   if(p){Object.assign(e,{unit:String(d[5]||''),volume:e.volume!==''&&e.volume!=null?e.volume:String(d[7]??''),unitPrice:doseCalculations.cataloguePrice(d),doseHa:String(d[3]??''),dose100:String(d[4]??''),dose:String(d[13]??'')});for(const k of ['unit','volume','doseHa','dose100','dose','unitPrice'])$('[data-entry="'+idx+'"][data-field="'+k+'"]').value=e[k];}
  }
  if(key==='dap')$('[data-sap-entry="'+idx+'"]').textContent=Number.isInteger(e.dap)?Math.floor(e.dap/7):'';
  if(['productId','unit','volume','doseHa','dose100','unitPrice'].includes(key)){Object.assign(e,doseCalculations.normalizeMetricDose(e));$('[data-entry="'+idx+'"][data-field="dose"]').value=e.dose;const c=doseCalculations.calculateDose(e);$('[data-cost-entry="'+idx+'"]').textContent=c.costHa==null?'':currency(Math.round(c.costHa*100));}
  el.closest('tr').className=sheetRowClass(e)+(!e.productId?' metric-missing':'');
 };
 container.onclick=event=>{const button=event.target.closest('[data-remove-entry],[data-duplicate-entry]');if(!button||button.disabled||!allowed('metrics.write'))return;
  if(button.dataset.duplicateEntry!==undefined){if(m.entries.length>=2000){$('#metric-form .error').textContent='Informe de 1 a 2.000 itens.';return;}const idx=Number(button.dataset.duplicateEntry),copy=structuredClone(m.entries[idx]);copy.id=newMetricRow().id;m.entries.splice(idx+1,0,copy);metricRows(idx+1);}
  else{m.entries.splice(Number(button.dataset.removeEntry),1);metricRows();}
 };
 const scroller=container.querySelector('.schedule-sheet');scroller.scrollTop=scroll.top;scroller.scrollLeft=scroll.left;
 if(focusIndex!==undefined){const field=container.querySelector('[data-entry="'+focusIndex+'"][data-field="dap"]');field?.focus({preventScroll:true});if(field){const row=field.closest('tr');if(row.offsetTop<scroller.scrollTop||row.offsetTop+row.offsetHeight>scroller.scrollTop+scroller.clientHeight)scroller.scrollTop=row.offsetTop-scroller.clientHeight/2;}}
}

function invoicesPage(){
 $('#content').innerHTML=sectionTitle('Financeiro / Recebimento de notas','Notas fiscais de entrada')+'<section class="panel"><div class="bar"><input id="invoice-search" type="search" placeholder="Número, fornecedor, documento ou chave" value="'+esc(invoiceTerm)+'" aria-label="Pesquisar notas">'+(allowed('invoices.configure')?'<button id="invoice-settings">Destinatários aceitos</button>':'')+(allowed('invoices.write')?'<button class="primary" id="new-invoice">Importar XML</button>':'')+'</div><div id="invoice-table"></div></section>';
 $('#invoice-search').oninput=e=>{invoiceTerm=e.target.value;invoicePage=0;loadInvoices()};
 if($('#invoice-settings'))$('#invoice-settings').onclick=()=>{const s=db['invoice-settings'];dialog('Destinatários aceitos',input('recipients','CNPJs / CPFs separados por vírgula',s.recipients.join(', '),'required')+'<p>Somente notas destinadas a estes documentos poderão ser importadas.</p>',b=>api('invoice-settings',{recipients:b.recipients.split(/[,;\n]+/),version:s.version}));};
 if($('#new-invoice'))$('#new-invoice').onclick=importInvoicePage;
 loadInvoices();
}
async function loadInvoices(){const request=++invoiceRequest;try{
 const data=await api('invoices?page='+invoicePage+'&q='+encodeURIComponent(invoiceTerm));if(view!=='invoices'||request!==invoiceRequest||!$('#invoice-table'))return;
 $('#invoice-table').innerHTML=miniTable(['Código','NF / série','Emissão','Fornecedor','Chave','Total','Status','Ação'],data.rows.map(r=>'<tr>'+cells([code(r.id),r.document.number+' / '+r.document.series,date(r.document.issued),compactSupplier(r.document.supplierName),r.document.key,currency(r.document.totalCents),r.status],[6])+'<td><button data-invoice="'+r.id+'">Consultar</button></td></tr>'))+pagination(data.total,invoicePage,'invoice');
 for(const b of document.querySelectorAll('[data-invoice]'))b.onclick=()=>invoiceDetail(Number(b.dataset.invoice));
 $('#invoice-prev').onclick=()=>{invoicePage--;loadInvoices()};$('#invoice-next').onclick=()=>{invoicePage++;loadInvoices()};
 }catch(e){if($('#invoice-table'))$('#invoice-table').innerHTML='<p class="error">'+esc(e.message)+'</p>';}}
function pagination(total,current,prefix,subtotal=''){
 const pages=Math.max(1,Math.ceil(total/50));
 const summary=subtotal?'<strong>'+esc(subtotal)+'</strong>':'';
 const count=prefix==='payable'?'':'<small>'+total+' registros · Página '+(current+1)+' de '+pages+'</small>';
 const controls=prefix==='payable'&&pages===1&&!current?'':'<div class="actions"><button id="'+prefix+'-prev" '+(!current?'disabled':'')+'>Anterior</button><button id="'+prefix+'-next" '+(current+1>=pages?'disabled':'')+'>Próxima</button></div>';
 return '<div class="foot"><div>'+summary+(summary&&count?' · ':'')+count+'</div>'+controls+'</div>';
}
function importInvoicePage(){
 $('#content').innerHTML=sectionTitle('Financeiro / Recebimento de notas','Nova nota fiscal de entrada')+'<section class="panel"><form id="invoice-import-form" class="operation-form"><h2>Importar XML da nota fiscal</h2><p>Leia os dados da nota, confira os produtos e as parcelas antes de confirmar a entrada.</p><label>Arquivo XML (até 2 MB)<input name="xml" type="file" accept=".xml,application/xml,text/xml" required></label><p class="muted">O XML original será preservado. Não há transmissão nem consulta à SEFAZ.</p><div class="error" role="alert"></div><div class="foot"><button type="button" id="invoice-back">Voltar para listagem</button><button class="primary" type="submit">Ler XML e preencher</button></div></form></section>';
 $('#invoice-back').onclick=invoicesPage;bindForm($('#invoice-import-form'),async()=>{const result=await api('invoice-import',{file:await file64($('[name="xml"]').files[0],2000000)});await invoiceDetail(result.id)});
}
const receiptUnitPrice=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:10});
function receiptAmountCents(text){
 const value=text.trim().replace(/^R\$\s*/,'');
 if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.replace(/\./g,'').split(',');
 const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return Number.isSafeInteger(cents)&&cents>0?cents:null;
}
const fiscalNoteTypes=['Não classificada','Produção','Serviço','Abastecimento','Adubo','Outros'];
const noteTypeLabel=type=>type==='Adubo'?'Adubos':type;
const noteTypeOptions=fiscalNoteTypes.map(type=>[type,noteTypeLabel(type)]);
const receiptPaymentMethod=boleto=>boleto===true?'Boleto':'Pix';
const receiptPaymentTerms=new Map([
 ['À vista',[0]],['1x',[30]],['2x',[30,60]],['3x',[30,60,90]],['4x',[30,60,90,120]],
 ['60d',[60]],['90d',[90]],['120d',[120]],['1x15',[15]],['3x15',[15,30,45]]
]);
function receiptDueDate(issued,days){
 const date=new Date(issued+'T12:00:00Z');
 date.setUTCDate(date.getUTCDate()+days);
 return date.toISOString().slice(0,10);
}
function matchingReceiptTerm(issued,plan){
 for(const [label,days] of receiptPaymentTerms){
  if(days.length===plan.length&&days.every((offset,i)=>receiptDueDate(issued,offset)===plan[i].due))return label;
 }
 return '';
}
function scheduleReceiptPayments(issued,total,days,previous){
 const base=Math.floor(total/days.length);
 return days.map((offset,i)=>({
  number:String(i+1).padStart(3,'0'),due:receiptDueDate(issued,offset),
  totalCents:base+(i===days.length-1?total%days.length:0),boleto:previous[i]?.boleto===true
 }));
}
async function invoiceDetail(id,returnToList=invoicesPage){try{
 const r=await api('invoice?id='+id);if(view!=='invoices')return;const d=r.document,service=d.model==='NFSE',edit=r.status==='Pendente'&&allowed('invoices.write');let plan=structuredClone(r.payment_plan?.installments||d.installments),reason=r.payment_plan?.reason||'';
 if(!plan.length)plan=[{number:'001',due:'',totalCents:d.totalCents}];
 const originalPlan=structuredClone(plan);
 const termOptions=Array.from(receiptPaymentTerms,([label,days])=>'<option value="'+label+'">'+label+(label==='À vista'?'':' · '+days.join('/')+' dias')+'</option>').join('');
 const info=(label,value)=>'<div><small>'+esc(label)+'</small><strong '+(label==='Situação'?'data-ui':'data-record')+'>'+esc(value)+'</strong></div>';
 const currentType=r.note_type||'Não classificada';
 const classify=edit&&allowed('fiscal.write')&&!r.has_classification;
 const typeField=classify?select('receipt-note-type','Tipo de nota',noteTypeOptions,currentType):info('Tipo de nota',noteTypeLabel(currentType));
 const summary='<header class="receipt-header"><h2 class="receipt-heading">Conferir entrada da nota fiscal</h2><button type="button" id="invoice-back" title="Voltar para listagem" aria-label="Voltar para listagem"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5 3 12l7 7M3 12h12a6 6 0 0 1 6 6"/></svg><span>Voltar</span></button>'+
  '<div class="receipt-supplier">'+info('Fornecedor informado na nota',d.supplierName)+info('CPF/CNPJ',fiscalDocument(d.supplierDocument))+'</div><div class="receipt-facts">'+info('Emissão',date(d.issued))+info('Total',currency(d.totalCents))+info('Situação',r.status)+typeField+'</div>'+
  '<a class="receipt-xml" aria-label="Baixar XML original" href="/api/invoice-xml?id='+r.id+'" download title="Baixar XML original"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 11v7m-3-3 3 3 3-3"/></svg><span>XML</span></a>'+
  '<div class="receipt-identifiers">'+info('Destinatário',fiscalDocument(d.recipientDocument))+info('Chave de acesso',d.key)+'</div></header>';
 const items=service?miniTable(['Serviço','Código de tributação','Valor bruto','Valor líquido'],d.items.map(i=>'<tr>'+cells([i.description,i.code,currency(d.grossCents),currency(d.totalCents)])+'</tr>')):miniTable(['Descrição original','Unidade','Quantidade','Valor unitário','Total','Produto UAL','Unidade de estoque','Entrada no estoque','Gerar estoque'],d.items.map(i=>{
  const selected=r.mappings[i.line];
  const products=db.products.filter(p=>p.id===p.family_id||p.id===selected).map(p=>[p.id,p.data[0]]);
  if(edit&&allowed('products.write'))products.push(['new','Novo produto…']);
  const product=select('map-'+i.line,'Produto UAL do item '+i.line,products,selected).replace('<select required','<select');
  const unit=r.stock_conversions[i.line]?.unit||r.stockUnits[selected]||'';
  const unitInput=input('unit-'+i.line,'Unidade de estoque',receiptUnitLabel(unit),'maxlength="20"');
  const quantity=input('entry-'+i.line,'Entrada no estoque do item '+i.line,'','type="number" step="any" min="0"');
  const generate=r.stock_conversions[i.line]?.generate??!r.stock_already_counted;
  return '<tr>'+cells([i.description,receiptUnitLabel(i.unit),fmt(Number(i.quantity)),receiptUnitPrice.format(i.unitPrice),currency(i.totalCents)])+
   '<td>'+product+'</td><td>'+unitInput+'</td><td>'+quantity+'</td>'+
   '<td><input type="checkbox" aria-label="Gerar estoque" name="generate-'+esc(i.line)+'" '+(generate?'checked':'')+'></td></tr>';
 }));
 $('#content').innerHTML=sectionTitle('Financeiro / Recebimento de notas','NF '+d.number+' / '+d.series)+'<section class="panel"><form id="invoice-form" class="operation-form">'+summary+
  '<fieldset '+(!edit?'disabled':'')+' style="border:0;padding:0;min-width:0"><div class="receipt-items"><h2>'+ (service?'Serviço da NFS-e':'Produtos do XML')+'</h2>'+items+'</div><section class="receipt-payment"><h2>Parcelas para pagamento</h2><div class="receipt-payment-controls"><label class="receipt-payment-terms">Condição de pagamento<select id="receipt-terms"><option value="">Conforme nota</option>'+termOptions+'</select></label>'+(edit?'<button type="button" id="receipt-recalculate">Atualizar parcelas</button>':'')+'</div><div id="invoice-plan"></div></section></fieldset><div class="error" role="alert"></div><div class="foot"><small>'+esc(r.confirmed_by?'Confirmada por '+r.confirmed_by:'Importada por '+r.created_by)+'</small>'+(edit?'<div class="actions"><button type="submit" name="save" value="pending">Salvar pendente</button><button type="submit" class="primary" name="save" value="confirm">Confirmar e dar entrada</button></div>':'')+'</div></form></section>';
 function renderPlan(){ $('#receipt-terms').value=matchingReceiptTerm(d.issued,plan);$('#invoice-plan').innerHTML=miniTable(['Parcela','Boleto','Forma de pagamento','Vencimento','Valor (R$)','Ação'],plan.map((p,i)=>'<tr><td>'+(i+1)+' de '+plan.length+'</td><td><input type="checkbox" aria-label="Boleto" data-plan="'+i+'" data-key="boleto" '+(p.boleto===true?'checked':'')+'></td><td><span id="payment-method-'+i+'" aria-live="polite">'+receiptPaymentMethod(p.boleto)+'</span></td><td><input aria-label="Vencimento '+(i+1)+'" type="date" data-plan="'+i+'" data-key="due" value="'+esc(p.due)+'"></td><td><input aria-label="Valor '+(i+1)+'" type="text" inputmode="decimal" required data-plan="'+i+'" data-key="totalCents" value="'+currency(p.totalCents)+'"></td><td><button type="button" data-remove-plan="'+i+'">Remover</button></td></tr>'))+'<p id="plan-sum"></p>';const sum=()=>$('#plan-sum').textContent='Total das parcelas: '+currency(plan.reduce((s,p)=>s+p.totalCents,0));sum();for(const el of document.querySelectorAll('[data-plan]')){
  const row=plan[el.dataset.plan],key=el.dataset.key;
  if(key==='totalCents'){
   el.oninput=()=>{const cents=receiptAmountCents(el.value);el.setCustomValidity(cents===null?'Informe um valor em reais, por exemplo R$ 1.234,56.':'');row.totalCents=cents??0;sum()};
   el.onblur=()=>{if(el.validity.valid)el.value=currency(row.totalCents)};
  }else if(key==='boleto')el.oninput=()=>{row.boleto=el.checked;$('#payment-method-'+el.dataset.plan).textContent=receiptPaymentMethod(row.boleto)};
  else el.oninput=()=>{row[key]=el.value;if(key==='due')$('#receipt-terms').value=matchingReceiptTerm(d.issued,plan)};
 }for(const b of document.querySelectorAll('[data-remove-plan]'))b.onclick=()=>{plan.splice(Number(b.dataset.removePlan),1);renderPlan()};}
 renderPlan();$('#invoice-back').onclick=returnToList;if(!service)bindInvoiceTranslations(r,d);if(!edit)return; 
 function updateSchedule(){
  const days=receiptPaymentTerms.get($('#receipt-terms').value);
  const error=$('#invoice-form .error');
  if(days&&d.totalCents<days.length){error.textContent='O valor da nota é insuficiente para essa quantidade de parcelas.';$('#receipt-terms').value=matchingReceiptTerm(d.issued,plan);return;}
  plan=days?scheduleReceiptPayments(d.issued,d.totalCents,days,plan):structuredClone(originalPlan);
  error.textContent='';renderPlan();
 }
 $('#receipt-terms').onchange=updateSchedule;
 $('#receipt-recalculate').onclick=updateSchedule;
 $('#invoice-form').onsubmit=async e=>{e.preventDefault();const confirmEntry=e.submitter?.value==='confirm';if(confirmEntry&&!confirm('Confirmar a entrada e criar '+plan.length+' conta(s) a pagar?'))return;const buttons=[...e.currentTarget.querySelectorAll('[type="submit"]')];buttons.forEach(b=>b.disabled=true);try{
  const selectedType=$('[name="receipt-note-type"]')?.value;
  await api('invoice',{id:r.id,version:r.version,...(classify&&selectedType&&selectedType!==currentType?{noteType:selectedType}:{}),confirm:confirmEntry,mappings:Object.fromEntries((service?[]:d.items).map(i=>[i.line,Number($('[name="map-'+i.line+'"]').value)||null])),conversions:Object.fromEntries((service?[]:d.items).map(i=>[i.line,{generate:$('[name="generate-'+i.line+'"]').checked,unit:receiptUnitValue($('[name="unit-'+i.line+'"]').value,r.stock_conversions[i.line]?.unit||r.stockUnits[$('[name="map-'+i.line+'"]').value]||i.unit),factor:Number($('[name="entry-'+i.line+'"]').dataset.factor)||null}])),paymentPlan:plan,paymentReason:reason});await invoiceDetail(r.id,returnToList);
 }catch(error){$('#invoice-form .error').textContent=error.message}finally{buttons.forEach(b=>b.disabled=false)}};
 }catch(e){alert(e.message)}}
function payablesPage(){
 $('#content').innerHTML=sectionTitle('Financeiro / Contas a pagar','Contas a pagar')+'<section class="panel"><div class="bar"><input id="payable-search" type="search" aria-label="Pesquisar contas a pagar" placeholder="Fornecedor ou número da nota" value="'+esc(payableTerm)+'">'+select('payable-status','Situação',[['open','Em aberto'],['paid','Pagas'],['all','Todas']],payableStatus)+'</div><div id="payable-table"></div></section>';
 $('#payable-search').oninput=e=>{payableTerm=e.target.value;payablePage=0;loadPayables()};$('[name="payable-status"]').onchange=e=>{payableStatus=e.target.value;payablePage=0;loadPayables()};loadPayables();
}
let payableRequest=0;
async function loadPayables(){const request=++payableRequest;try{const data=await api('payables?page='+payablePage+'&q='+encodeURIComponent(payableTerm)+'&status='+payableStatus);if(view!=='payables'||request!==payableRequest)return;
 $('#payable-table').innerHTML=miniTable(['NF','Fornecedor','Parcela','Vencimento','Valor','Forma de pagamento','Situação','Pago em','Usuário','Ação'],data.rows.map(r=>'<tr>'+cells([r.number,compactSupplier(r.supplier),r.installment,date(r.due),currency(r.amount_cents),receiptPaymentMethod(r.boleto),r.paid_on?'Pago':r.due<todayLocal()?'Em atraso':'Em aberto',r.paid_on?date(r.paid_on):'',r.paid_by||''],[5,6])+'<td>'+(allowed('invoices.pay')?'<button data-payable="'+r.id+'">'+(r.paid_on?'Estornar baixa':'Registrar pagamento')+'</button>':'')+'</td></tr>'))+pagination(data.total,payablePage,'payable','Total filtrado: '+currency(data.cents));
 for(const b of document.querySelectorAll('[data-payable]'))b.onclick=()=>{const r=data.rows.find(x=>x.id===Number(b.dataset.payable)),reverse=!!r.paid_on;dialog(reverse?'Estornar baixa':'Registrar pagamento manual','<p>'+esc(r.supplier)+' · NF '+esc(r.number)+' · '+currency(r.amount_cents)+'</p>'+(!reverse?input('paidOn','Data do pagamento',todayLocal(),'type="date" required max="'+todayLocal()+'"'):'')+input('notes',reverse?'Motivo do estorno':'Observação / comprovante','',reverse?'required minlength="5" maxlength="2000"':'maxlength="2000"')+'<small>Este registro não realiza transferência bancária.</small>',v=>api('payables',{id:r.id,version:r.version,reverse,paidOn:v.paidOn,notes:v.notes}));};
 if($('#payable-prev'))$('#payable-prev').onclick=()=>{payablePage--;loadPayables()};if($('#payable-next'))$('#payable-next').onclick=()=>{payablePage++;loadPayables()};
 }catch(e){if($('#payable-table'))$('#payable-table').innerHTML='<p class="error">'+esc(e.message)+'</p>';}}

const receiptUnitNames=new Map(Object.entries({un:'Unidade',und:'Unidade',unid:'Unidade',rl:'Rolo',kg:'Quilograma',g:'Grama',l:'Litro',lt:'Litro',ml:'Mililitro',cx:'Caixa',pc:'Peça',m:'Metro'}));
function receiptUnitLabel(value){return receiptUnitNames.get(String(value).toLowerCase())||value||'';}
function receiptUnitValue(label,original){
 if(original&&receiptUnitLabel(original)===label)return original;
 for(const [code,name] of receiptUnitNames)if(name.toLowerCase()===label.trim().toLowerCase())return code==='l'?'L':code;
 return label.trim();
}
function bindInvoiceTranslations(invoice,document){
 const normalize=u=>({l:'L',lt:'L',litro:'L',litros:'L',ml:'ml',kg:'kg',g:'g',un:'un',und:'un',unid:'un'})[String(u).trim().toLowerCase()]||String(u).trim();
 for(const item of document.items){
  const product=$('[name="map-'+item.line+'"]'),unit=$('[name="unit-'+item.line+'"]'),entry=$('[name="entry-'+item.line+'"]');
  const saved=invoice.stock_conversions[item.line],source=normalize(item.unit);
  function suggestEntry(){
   const target=normalize(receiptUnitValue(unit.value,invoice.stockUnits[product.value]||item.unit));
   let factor;
   if(saved?.factor&&String(product.value)===String(invoice.mappings[item.line])&&normalize(saved.unit)===target)factor=saved.factor;
   else if(source===target)factor=1;
   else if((source==='ml'&&target==='L')||(source==='g'&&target==='kg'))factor=0.001;
   else if((source==='L'&&target==='ml')||(source==='kg'&&target==='g'))factor=1000;
   entry.dataset.factor=factor||'';
   entry.value=factor?String(Number((Number(item.quantity)*factor).toFixed(10))):'';
  }
  function choose(){
   if(!unit.value)unit.value=receiptUnitLabel(invoice.stockUnits[product.value]||(source==='ml'?'L':source==='g'?'kg':source));
   suggestEntry();
  }
  let previous=product.value;
  product.onchange=()=>{if(product.value==='new'){product.value=previous;createProduct(item);return}previous=product.value;unit.value='';choose()};
  unit.onchange=suggestEntry;
  entry.oninput=()=>{entry.dataset.factor=entry.valueAsNumber>0?String(entry.valueAsNumber/Number(item.quantity)):''};
  choose();
 }
 function createProduct(item){
  modal.classList.remove('product-dialog');modal.innerHTML='<form><h2>Cadastrar produto pela nota</h2>'+input('name','Nome do produto na UAL',item.description,'required maxlength="300"')+input('unit','Unidade de estoque','','required maxlength="20" placeholder="L, kg ou un"')+input('ncm','NCM do XML',item.ncm||'Não informado','readonly')+input('cfop','CFOP do XML',item.cfop||'Não informado','readonly')+'<p class="muted">Ao salvar, o nome digitado será cadastrado e vinculado ao item. NCM e informações fiscais serão copiados do XML. O produto ficará em análise para completar os dados agronômicos.</p><div class="error" role="alert"></div><div class="foot"><button type="button" data-act="close">Cancelar</button><button class="primary" type="submit">Cadastrar e vincular</button></div></form>';modal.showModal();
  bindForm(modal.querySelector('form'),async b=>{const p=await api('invoice-product',{invoiceId:invoice.id,line:item.line,...b});if(!db.products.some(v=>v.id===p.id))db.products.push(p);productIndex.set(p.id,p);invoice.stockUnits[p.id]=b.unit;
   for(const source of document.items){const select=$('[name="map-'+source.line+'"]');if(!Array.from(select.options).some(o=>o.value===String(p.id)))select.add(new Option(p.data[0],p.id),select.querySelector('option[value="new"]'));}
   const select=$('[name="map-'+item.line+'"]');select.value=p.id;select.dispatchEvent(new Event('change'));modal.close();});
 };
}
let stockTerm='',stockPageNumber=0;
function stockPage(){
 $('#content').innerHTML=sectionTitle('Estoque / Saldos e contagens','Estoque de produtos')+'<section class="panel"><div class="operation-note">Registre a contagem física atual para iniciar o saldo. As notas confirmadas depois entram automaticamente pela conversão conferida. Aplicações geradas no fito são previsões; a baixa de consumo é feita separadamente.</div><div class="bar"><input id="stock-query" type="search" aria-label="Pesquisar estoque" placeholder="Pesquisar produto" value="'+esc(stockTerm)+'"></div><div id="stock-table"></div></section>';
 $('#stock-query').oninput=e=>{stockTerm=e.target.value;stockPageNumber=0;stockTable()};stockTable();
}
function stockTable(){
 const all=db.stock.filter(p=>!stockTerm||fold(p.data[0]).includes(fold(stockTerm))||familyCode(p).includes(stockTerm));stockPageNumber=Math.min(stockPageNumber,Math.max(0,Math.ceil(all.length/50)-1));
 $('#stock-table').innerHTML=miniTable(['Código','Produto','Unidade','Saldo','Contagem física','Ação'],all.slice(stockPageNumber*50,(stockPageNumber+1)*50).map(p=>'<tr>'+cells([familyCode(p),p.data[0],p.unit||'A definir',p.unit_conflicts?'Conferir unidades':fmt(Number(p.balance)),p.counted_at?new Date(p.counted_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Não conferida'],[...(p.unit?[]:[2]),3,4])+'<td>'+(allowed('stock.write')?'<button data-count-stock="'+p.id+'">Contar estoque</button>':'')+'<button data-stock-history="'+p.id+'">Movimentos</button></td></tr>'))+pagination(all.length,stockPageNumber,'stock');
 $('#stock-prev').onclick=()=>{stockPageNumber--;stockTable()};$('#stock-next').onclick=()=>{stockPageNumber++;stockTable()};
 for(const button of document.querySelectorAll('[data-count-stock]'))button.onclick=()=>{const p=db.stock.find(p=>p.id===Number(button.dataset.countStock));dialog('Registrar contagem física','<p>'+registered(p.data[0])+' <span>· Saldo registrado:</span> '+fmt(Number(p.balance))+' '+esc(p.unit||'')+'</p>'+input('unit','Unidade do estoque',p.unit||'','required maxlength="20" '+(p.unit?'readonly':'placeholder="L, kg ou un"'))+input('quantity','Quantidade contada fisicamente','','type="number" min="0" max="1000000000" step="0.000001" required')+input('notes','Observação / motivo',p.counted_at?'':'Contagem inicial',p.counted_at?'required minlength="5" maxlength="2000"':'maxlength="2000"')+'<small>A diferença será registrada como ajuste, mantendo os movimentos anteriores.</small>',b=>api('stock',{productId:p.id,version:p.version,unit:b.unit,quantity:Number(b.quantity),notes:b.notes}));};
 for(const button of document.querySelectorAll('[data-stock-history]'))button.onclick=()=>stockHistory(Number(button.dataset.stockHistory));
}
async function stockHistory(productId,current=0){try{const data=await api('stock-moves?product='+productId+'&page='+current);modal.classList.add('product-dialog');modal.innerHTML='<h2>Movimentos — '+esc(db.stock.find(p=>p.id===productId)?.data[0])+'</h2>'+miniTable(['Data','Tipo','Quantidade','Unidade','Usuário','Referência'],data.rows.map(m=>'<tr>'+cells([new Date(m.at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),m.kind,fmt(Number(m.quantity)),m.unit,m.actor,m.notes],[1])+'</tr>'))+pagination(data.total,current,'movement')+'<button type="button" data-act="close">Fechar</button>';if(!modal.open)modal.showModal();$('#movement-prev').onclick=()=>stockHistory(productId,current-1);$('#movement-next').onclick=()=>stockHistory(productId,current+1)}catch(e){alert(e.message)}}
function bindStockAppButtons(){for(const button of document.querySelectorAll('[data-stock-app]'))button.onclick=()=>{const app=db.apps.find(a=>a.id===Number(button.dataset.stockApp)),reverse=!!app.stock_consumed;dialog(reverse?'Estornar consumo':'Baixar consumo da aplicação','<p>'+esc(prodName(app.data[2]))+' · '+esc(areaName(app.data[1]))+' · '+date(app.data[0])+'</p>'+(!reverse?'<p>Confirme que a aplicação foi executada. A dose por hectare da métrica será multiplicada pela área e convertida para a unidade do estoque.</p>':'')+input('notes',reverse?'Motivo do estorno':'Observação','',reverse?'required minlength="5" maxlength="2000"':'maxlength="2000"'),b=>api('stock-use',{appId:app.id,version:app.version,reverse,notes:b.notes}));};}
let planningWeeks=12,planningTerm='',planningData=null,planningRequest=0;
async function planningPage(){const ticket=++planningRequest;planningData=null;
 $('#content').innerHTML=sectionTitle('Estoque / Planejamento','Necessidade de produtos por semana')+'<section class="panel"><div class="bar">'+input('weeks','Semanas',planningWeeks,'type="number" min="1" max="52"')+'<input id="planning-query" type="search" placeholder="Filtrar produto" aria-label="Filtrar necessidade por produto" value="'+esc(planningTerm)+'"><button id="planning-export" class="excel-export" aria-label="Exportar XLSX" title="Exportar XLSX"><svg viewBox="0 0 32 32" width="27" height="27" aria-hidden="true"><rect x="11" y="3" width="19" height="26" rx="2" fill="#21a366"/><path d="M18 3h10a2 2 0 0 1 2 2v11H18z" fill="#33c481"/><path d="M18 11h10M18 16h10M18 21h10M23 6v20" stroke="#fff" stroke-width="1.2" opacity=".7"/><rect x="2" y="8" width="18" height="18" rx="2" fill="#107c41"/><path d="m7 12 7 10m0-10L7 22" stroke="white" stroke-width="2.4"/></svg></button></div><div class="operation-note">Previsão = dose por hectare × área, com conversão para a unidade do estoque. Usa aplicações não baixadas e exclui “Não realizado”. Saldo projetado negativo indica falta; a coluna “Comprar na semana” informa a necessidade adicional, considerando as faltas anteriores.</div><div id="planning-table">Carregando previsão…</div></section>';
 $('[name="weeks"]').onchange=e=>{planningWeeks=Math.max(1,Math.min(52,Number(e.target.value)||12));planningPage()};$('#planning-query').oninput=e=>{planningTerm=e.target.value;planningTable()};$('#planning-export').onclick=()=>{if(planningData)exportXlsx('Necessidade semanal',[planningHeaders,...planningRows().map(planningValues)])};
 try{const data=await api('planning?weeks='+planningWeeks);if(view!=='planning'||ticket!==planningRequest)return;planningData=data;planningTable()}catch(e){if(view==='planning'&&ticket===planningRequest&&$('#planning-table'))$('#planning-table').textContent=e.message}
}
const planningHeaders=['Semana a partir de','Produto','Unid.','Saldo projetado inicial','Necessidade','Comprar na semana','Saldo projetado final','Contagem'];
const planningRows=()=>planningData.rows.filter(r=>r.need>0&&(!planningTerm||fold(r.product).includes(fold(planningTerm))));
const planningValues=r=>[date(r.week),r.product,r.unit,Math.round(r.opening*1e6)/1e6,Math.round(r.need*1e6)/1e6,Math.round(r.shortage*1e6)/1e6,Math.round(r.projected*1e6)/1e6,r.counted?'Conferida':'Não conferida'];
function planningTable(){if(!planningData)return;const rows=planningRows();$('#planning-table').innerHTML=(planningData.warnings.length?'<div class="operation-note"><strong>'+planningData.warnings.length+' aplicação(ões) fora do cálculo por falta de dados:</strong>'+miniTable(['Aplicação','Data','Produto','Pendência'],planningData.warnings.map(w=>'<tr>'+cells([code(w.appId),date(w.date),w.product||'',w.reason],[3])+'</tr>'))+'</div>':'')+miniTable(planningHeaders,rows.map(r=>'<tr class="'+(!r.counted||r.shortage>0?'metric-missing':'')+'">'+cells(planningValues(r).map(fmt),[7])+'</tr>'))+(!rows.length?'<p class="empty">Nenhuma necessidade calculada neste período. Confira os filtros, a métrica e as aplicações.</p>':'');}





