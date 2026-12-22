let schedulesWeek='',schedulesTerm='',schedulesPeriod='2027.1',schedulesLatada='',schedulesArea='',schedulesPruning='',scheduleRequest=0;
const scheduleCols=['SEM','DAP','PARCELA','SAP','Data','Código','Produtos','Grupo','Classe','Alvo','Unid.','Vol. (L/ha)','Dose/ha','Dose/100L','Forma','Dose final/ha','R$/ha','Situação','Observações'];
function isoWeek(value){return Number(fieldCalculations.excelWeek(value).split('/')[0])||'';}
function sheetRowClass(e){if(e.dap===null)return 'sheet-pending';if(/extra/i.test(e.situation||''))return 'sheet-extra';if(/2[°º]|2ª/.test(e.form||''))return 'sheet-second';if(/herbicida/i.test(e.form||''))return 'sheet-herbicide';return 'sheet-standard';}
const displayDose=v=>String(v??'').replace(/^(\d+)\.(\d+)$/,'$1,$2');
function scheduleValues(e,parcel){return [isoWeek(e.date),e.dap??'',parcel,Number.isInteger(e.dap)?Math.floor(e.dap/7):'',e.date?date(e.date):'',String(e.productCode||'').replace(/^\d+/,n=>n.padStart(4,'0')),e.productName||e.sourceProduct||'',e.group||'',e.class||'',e.target||'',e.unit||'',e.volume??'',displayDose(e.doseHa),displayDose(e.dose100),e.form||'',displayDose(e.dose),e.costHa==null?'':currency(Math.round(e.costHa*100)),e.situation||'',e.notes||''];}
function sheetTable(headers,rows){return '<div class="schedule-sheet scroll" tabindex="0" aria-label="Planilha da programação"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';}
function listedLatadas(areas){return [...new Set(areas.map(a=>a.latada).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}));}
function fieldAreaLabel(area){
 const ha=String(area.hectares??'').replace('.',',');
 return [area.valve?'Válvula '+area.valve:'',ha?ha+' ha':'',area.variety].filter(Boolean).join(' · ');
}
async function schedulesPage(){
 $('#content').innerHTML='<section class="panel"><div class="schedule-filters"><label class="schedule-search">Pesquisar programações<input id="schedules-search" type="search" placeholder="Pesquisar programação, parcela, ciclo ou métrica" value="'+esc(schedulesTerm)+'"></label><label>Prog.<select id="schedules-period"></select></label><label>Latada<select id="schedules-latada"><option value="">Todas</option></select></label><label class="schedule-area-filter">Área e variedade<select id="schedules-area" disabled><option value="">Selecione a latada</option></select></label><label>Data de poda<select id="schedules-pruning" disabled><option value="">Selecione a área</option></select></label>'+(allowed('apps.write')?'<button class="primary" id="new-schedule">+Novo</button>':'')+'</div><div id="schedules-list"></div></section>';
 const periods=new Set(['2027.1','2027.2','2028.1','2028.2',schedulesPeriod]);
 const period=$('#schedules-period'),latada=$('#schedules-latada'),area=$('#schedules-area'),pruning=$('#schedules-pruning');let prunings=[],areas=[];
 function renderAreas(){
  const available=areas.filter(a=>a.latada===schedulesLatada);
  if(!available.some(a=>String(a.id)===schedulesArea))schedulesArea='';
  area.disabled=!schedulesLatada;
  area.innerHTML='<option value="">'+(schedulesLatada?'Todas as áreas':'Selecione a latada')+'</option>'+available.map(a=>{
   const label=fieldAreaLabel(a);
   return '<option value="'+esc(a.id)+'">'+esc(label)+'</option>';
  }).join('');
  area.value=schedulesArea;
 }
 function renderPeriods(){period.innerHTML='<option value="">Todos</option>'+[...periods].filter(Boolean).sort().map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('');period.value=schedulesPeriod;}
 function renderDates(){const dates=[...new Set(prunings.filter(p=>String(p.area_id)===schedulesArea&&(!schedulesPeriod||p.cycle===schedulesPeriod)).map(p=>p.date).filter(Boolean))].sort();if(!dates.includes(schedulesPruning))schedulesPruning='';pruning.disabled=!schedulesArea;pruning.innerHTML='<option value="">'+(schedulesArea?'Todas as datas':'Selecione a área')+'</option>'+dates.map(d=>'<option value="'+esc(d)+'">'+esc(date(d))+'</option>').join('');pruning.value=schedulesPruning;}
 const weekLabel=document.createElement('label');weekLabel.textContent='A partir da semana';const week=document.createElement('select');week.id='schedules-week';week.innerHTML='<option value="">Todas</option>'+Array.from({length:53},(_,i)=>'<option value="'+(i+1)+'">'+(i+1)+'</option>').join('');week.value=schedulesWeek;weekLabel.append(week);document.querySelector('.schedule-filters').insertBefore(weekLabel,$('#new-schedule'));week.onchange=()=>{schedulesWeek=week.value;loadSchedules()};
 renderPeriods();let timer;$('#schedules-search').oninput=e=>{schedulesTerm=e.target.value;clearTimeout(timer);timer=setTimeout(loadSchedules,250)};
 latada.onchange=()=>{schedulesLatada=latada.value;schedulesArea='';schedulesPruning='';renderAreas();renderDates();loadSchedules()};
 period.onchange=()=>{schedulesPeriod=period.value;renderDates();loadSchedules()};area.onchange=()=>{schedulesArea=area.value;schedulesPruning='';renderDates();loadSchedules()};pruning.onchange=()=>{schedulesPruning=pruning.value;loadSchedules()};
 if($('#new-schedule'))$('#new-schedule').onclick=()=>newSchedule().catch(e=>alert(e.message));
 try{const options=await api('schedule-filters');if(!period.isConnected)return;prunings=options.prunings;for(const p of prunings)periods.add(p.cycle);renderPeriods();
 areas=options.areas;
 const latadas=listedLatadas(areas);
 if(!latadas.includes(schedulesLatada))schedulesLatada='';
 latada.innerHTML='<option value="">Todas</option>'+latadas.map(value=>'<option value="'+esc(value)+'">Latada '+esc(value)+'</option>').join('');
 latada.value=schedulesLatada;renderAreas();renderDates();loadSchedules();}catch(e){if(period.isConnected)$('#schedules-list').innerHTML='<p class="error">'+esc(e.message)+'</p>';}
}
async function loadSchedules(){if(view!=='apps'||!$('#schedules-list'))return;const ticket=++scheduleRequest;try{
 const result=await api('schedule-applications?q='+encodeURIComponent(schedulesTerm)+'&cycle='+encodeURIComponent(schedulesPeriod)+'&latada='+encodeURIComponent(schedulesLatada)+'&areaId='+encodeURIComponent(schedulesArea)+'&pruningDate='+encodeURIComponent(schedulesPruning)+'&fromWeek='+encodeURIComponent(schedulesWeek));if(view!=='apps'||ticket!==scheduleRequest||!$('#schedules-list'))return;

 const writable=allowed('apps.write'),drafts=new Map(),rows=new Map(result.rows.map(r=>[r.id,r]));
 const numericFields={13:'volume',14:'doseHa',15:'dose100',21:'unitPrice'};
 const headers=['Selecionar','Prog.',...scheduleCols,'Preço / L, kg ou un','Quantidade na área','Custo na área','Data de poda','Métrica','Criado por','Realização',...(writable?['Ação']:[])];
 const values=(r,e)=>{const parcel=r.area_data?'L'+r.area_data[0]+'-'+r.area_data[1]:r.area_name,c=doseCalculations.calculateDose({...e,doseHa:e.dose,dose100:0},e.areaHa);return [code(r.schedule_id),r.cycle,...scheduleValues(e,parcel),e.unitPrice??'',c.quantity??'',c.costTotal==null?'':currency(Math.round(c.costTotal*100)),r.pruning_date?date(r.pruning_date):'',r.metric_name,r.created_by]};
 const input=(r,key,value,label)=>'<input data-application-field="'+key+'" aria-label="'+esc(label)+' '+r.id+'" value="'+esc(value??'')+'" '+(key==='notes'?'maxlength="2000"':'inputmode="decimal" maxlength="30"')+'>';
 $('#schedules-list').innerHTML=sheetTable(headers,result.rows.map(r=>'<tr data-application-id="'+r.id+'" class="'+sheetRowClass(r.entry)+'">'+values(r,r.entry).map((v,i)=>'<td data-application-col="'+i+'" '+(i===20?'class="sheet-notes"':'')+'>'+(writable&&(numericFields[i]||i===20)?input(r,numericFields[i]||'notes',v,headers[i]):'<span data-record>'+esc(v)+'</span>')+'</td>').join('')+'<td data-ui>'+(writable?'<input type="checkbox" data-realized="'+r.id+'" aria-label="Realizado '+r.id+'" '+(r.realization==='Realizado'?'checked':'')+'>':esc(r.realization))+'</td>'+(writable?'<td><button type="button" data-save-application="'+r.id+'" disabled>Salvar</button><span class="application-message" role="status"></span></td>':'')+'</tr>'))+(!result.total?'<p class="empty">Nenhuma programação cadastrada.</p>':'');

 // Keep stored column indexes while removing the selection checkbox column.
 window.applicationCellSelection?.destroy();
 const table=$('#schedules-list table');
 if(table)for(const tr of table.rows){const cells=[...tr.children],notes=cells[20],realization=cells[27];tr.prepend(realization);tr.append(cells[1]);tr.append(notes);cells[0].remove();}
 $('#schedules-list').insertAdjacentHTML('beforeend','<div class="foot cell-range-status" id="application-subtotal" aria-live="polite"></div>');
 const selection=bindSheetSelection(table,{status:$('#application-subtotal'),numericColumns:new Set([2,3,5,13,14,15,17,18,21,22,23])});window.applicationCellSelection=selection;
 function subtotal(){selection?.refresh();}
 $('#schedules-list').addEventListener('change',async event=>{
  const box=event.target;if(!box.matches('[data-realized]'))return;
  const id=Number(box.dataset.realized),r=rows.get(id),row=box.closest('tr'),controls=row.querySelectorAll('input,select,button'),message=row.querySelector('.application-message'),previous=r.realization;
  controls.forEach(el=>el.disabled=true);
  try{await api('schedule-status',{scheduleId:r.schedule_id,appId:id,version:r.version,realization:box.checked?'Realizado':'Não realizado'});r.version++;r.realization=box.checked?'Realizado':'Não realizado';message.textContent='';}
  catch(e){box.checked=previous==='Realizado';message.textContent=e.message;}
  finally{controls.forEach(el=>el.disabled=false);row.querySelector('[data-save-application]').disabled=!drafts.has(id);}
 },{signal:(window.applicationListController?.abort(),window.applicationListController=new AbortController(),window.applicationListController.signal)});
 function update(event){
  const field=event.target.dataset.applicationField;if(!field)return;
  const row=event.target.closest('[data-application-id]'),id=Number(row.dataset.applicationId),r=rows.get(id),draft={...(drafts.get(id)||{}),[field]:event.target.value};
  for(const key of Object.keys(draft))if(String(draft[key])===String(key==='realization'?r.realization:r.entry[key]??''))delete draft[key];
  if(Object.keys(draft).length)drafts.set(id,draft);else drafts.delete(id);
  const doseEdited=['volume','doseHa','dose100','unitPrice'].some(k=>Object.hasOwn(draft,k)),entry=doseEdited?doseCalculations.normalizeMetricDose({...r.entry,...draft}):{...r.entry,...draft},v=values(r,{...entry,costHa:doseEdited?doseCalculations.calculateDose(entry).costHa:entry.costHa});
  for(const col of [17,18,22,23])row.querySelector('[data-application-col="'+col+'"] span').textContent=v[col];
  row.querySelector('[data-save-application]').disabled=!drafts.has(id);row.querySelector('.application-message').textContent='';subtotal();
 }
 $('#schedules-list').oninput=update;$('#schedules-list').onchange=update;
 $('#schedules-list').onclick=async event=>{
  const button=event.target.closest('[data-save-application]');if(!button)return;
  const id=Number(button.dataset.saveApplication),draft=drafts.get(id);if(!draft)return;
  const r=rows.get(id),entry={...r.entry,...draft},row=button.closest('tr'),message=row.querySelector('.application-message'),controls=row.querySelectorAll('input,select,button');
  controls.forEach(el=>el.disabled=true);
  try{
   const saved=await api('schedule-application',{scheduleId:r.schedule_id,appId:id,version:r.version,...Object.fromEntries(['volume','doseHa','dose100','unitPrice','notes'].map(key=>[key,String(entry[key]??'')])),realization:draft.realization??r.realization});
   r.entry={...r.entry,...saved.entry,productCode:r.entry.productCode};r.realization=saved.realization;r.version=saved.version;drafts.delete(id);
   const v=values(r,r.entry);for(const col of [17,18,22,23])row.querySelector('[data-application-col="'+col+'"] span').textContent=v[col];
   for(const el of row.querySelectorAll('[data-application-field]'))el.value=el.dataset.applicationField==='realization'?r.realization:['doseHa','dose100'].includes(el.dataset.applicationField)?displayDose(r.entry[el.dataset.applicationField]):r.entry[el.dataset.applicationField]??'';
   message.textContent='';subtotal();
  }catch(e){message.textContent=e.message;}finally{controls.forEach(el=>el.disabled=false);button.disabled=!drafts.has(id);}
 };

 }catch(e){if($('#schedules-list'))$('#schedules-list').innerHTML='<p class="error">'+esc(e.message)+'</p>';}}
async function newSchedule(){
 const options=await api('schedule-options');if(view!=='apps')return;
 for(const m of options.metrics)for(const e of m.entries){if(e.unitPrice===undefined){const price=doseCalculations.cataloguePrice(options.products.find(p=>p.id===e.productId)?.data);if(price!=='')e.unitPrice=price;}}
 const choices=options.metrics.filter(m=>m.active);let selected=new Set(),metric=null,baseDate='',previewEntries=[],draftChanges=new Map();
 $('#content').innerHTML=sectionTitle('Campo / Produção / Fitossanitário','Nova programação')+'<section class="panel"><form id="schedule-form" class="operation-form"><div class="schedule-controls">'+input('workYear','Ano de trabalho',workYear,'type="number" min="1900" max="9998" required')+select('latada','Latada',[...new Set(options.areas.map(a=>String(a.data[0])))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true})).map(v=>[v,'Latada '+v]),'')+select('areaId','Área em prévia',[],'')+select('cycle','Ciclo',cycles().map(c=>[c,c]),'')+select('metricId','Métrica',choices.map(m=>[m.id,m.name+(m.active?'':' (inativa)')]),'')+'</div><p id="schedule-base" class="muted"></p><div class="bar"><span id="schedule-selection"></span></div><div id="schedule-preview"><p class="empty">Selecione a parcela, o ciclo e a métrica.</p></div><div class="error" role="alert"></div><div class="foot"><button type="button" id="schedule-cancel">Voltar para listagem</button><button type="submit" class="primary">Salvar programação</button></div></form></section>';
 const form=$('#schedule-form');
 if(schedulesPeriod){const y=Number(schedulesPeriod.slice(0,4));form.elements.workYear.value=y;form.elements.cycle.innerHTML='<option value="">Selecione</option>'+[y+'.1',y+'.2',(y+1)+'.1',(y+1)+'.2'].map(c=>'<option>'+c+'</option>').join('');form.elements.cycle.value=schedulesPeriod;}form.elements.latada.value=schedulesLatada;
 const plots=()=>options.areas.filter(a=>String(a.data[0])===form.elements.latada.value);
 const pruning=a=>options.prunings.find(p=>String(p.data[0])===String(a.id)&&p.data[1]===form.elements.cycle.value)?.data[2]||'';
 function setPlots(){form.elements.areaId.innerHTML=plots().map(a=>'<option value="'+a.id+'">'+esc(areaLabelForSchedule(a.data))+'</option>').join('');}
 setPlots();if(plots().some(a=>String(a.id)===schedulesArea))form.elements.areaId.value=schedulesArea;
 form.elements.latada.onchange=()=>{setPlots();rebuild()};
 function rebuild(){
  const next=choices.find(m=>m.id===Number(form.elements.metricId.value));
  if(next?.id!==metric?.id){metric=next;draftChanges.clear();selected=new Set((metric?.entries||[]).filter(e=>Number.isInteger(e.dap)).map(e=>e.id));}
  baseDate=options.prunings.find(p=>String(p.data[0])===form.elements.areaId.value&&p.data[1]===form.elements.cycle.value)?.data[2]||'';
  for(const name of ['workYear','latada','cycle'])form.elements[name].disabled=!!metric;
  form.elements.metricId.disabled=!form.elements.areaId.value||!form.elements.cycle.value||!baseDate;
  $('#schedule-base').textContent=(metric&&!metric.active?'Métrica inativa: confira e ative no cadastro antes de salvar. ':'')+(baseDate?'Data de referência: '+date(baseDate):'Cadastre a data de referência para calcular as datas.');
  if(plots().length)$('#schedule-base').textContent='Programação para toda a latada · '+plots().map(a=>'Válvula '+a.data[1]+': '+(pruning(a)?date(pruning(a)):'sem poda neste ciclo')).join(' · ');
  previewEntries=(metric?.entries||[]).map(original=>{const e=doseCalculations.normalizeMetricDose({...original,...draftChanges.get(original.id)}),p=options.products.find(p=>p.id===e.productId),d=p?.data||[];let day='';if(baseDate&&Number.isInteger(e.dap)){const dt=new Date(baseDate+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()+e.dap);day=dt.toISOString().slice(0,10);}return {...e,date:day,productName:d[0]||e.sourceProduct,productCode:p?.product_code||'',group:e.group??d[11],class:d[9],target:d[10],costHa:doseCalculations.calculateDose(e).costHa};});
  render();
 }
 function validDap(e){return Number.isInteger(e.dap)&&e.dap>=-730&&e.dap<=1460;}
 function previewInput(e,i,key,label,extra=''){return '<input data-preview-entry="'+i+'" data-preview-field="'+key+'" aria-label="'+label+' item '+(i+1)+'" '+extra+' value="'+esc(['doseHa','dose100'].includes(key)?displayDose(e[key]):e[key]??'')+'">';}
 function previewValues(e){const area=options.areas.find(a=>String(a.id)===form.elements.areaId.value),parcel=area?'L'+area.data[0]+'-'+area.data[1]:'',c=doseCalculations.calculateDose(e,area?.data[2]);return [...scheduleValues(e,parcel),c.quantity??'',c.costTotal==null?'':currency(Math.round(c.costTotal*100))];}
 function updateSelection(){ $('#schedule-selection').textContent=selected.size+' de '+previewEntries.length+' itens selecionados'; }
 function render(){
  updateSelection();
  const editable={1:['dap','DAP','type="number" step="1" min="-730" max="1460"'],11:['volume','Calda (L/ha)','inputmode="decimal" maxlength="30"'],12:['doseHa','Dose/ha','inputmode="decimal" maxlength="30"'],13:['dose100','Dose/100L','inputmode="decimal" maxlength="30"']};
  $('#schedule-preview').innerHTML=sheetTable([...scheduleCols,'Quantidade na área','Custo na área','Preço / L, kg ou un','Usar'],previewEntries.map((e,i)=>'<tr data-preview-row="'+i+'" class="'+sheetRowClass(e)+(selected.has(e.id)?'':' sheet-unused')+'">'+previewValues(e).map((v,col)=>'<td data-preview-column="'+col+'" '+(!editable[col]?'data-record':'')+'>'+(editable[col]?previewInput(e,i,...editable[col]):esc(v))+'</td>').join('')+'<td>'+previewInput(e,i,'unitPrice','Preço / L, kg ou un','inputmode="decimal" maxlength="30"')+'</td><td><input type="checkbox" data-use-entry="'+i+'" aria-label="Usar item '+(i+1)+'" '+(!validDap(e)?'disabled title="Preencha o DAP nesta linha para usar este item." ':'')+(selected.has(e.id)?'checked':'')+'></td></tr>'));
 }
 $('#schedule-preview').oninput=event=>{
  const el=event.target;if(el.dataset.previewEntry===undefined)return;const i=Number(el.dataset.previewEntry),e=previewEntries[i],key=el.dataset.previewField;
  e[key]=key==='dap'?(el.value===''?null:Number(el.value)):el.value;draftChanges.set(e.id,{...(draftChanges.get(e.id)||{id:e.id}),[key]:e[key]});
  Object.assign(e,doseCalculations.normalizeMetricDose(e));e.costHa=doseCalculations.calculateDose(e).costHa;e.date='';if(baseDate&&validDap(e)){const dt=new Date(baseDate+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()+e.dap);e.date=dt.toISOString().slice(0,10);}
  const row=el.closest('tr'),box=row.querySelector('[data-use-entry]');box.disabled=!validDap(e);box.title=box.disabled?'Preencha o DAP nesta linha para usar este item.':'';if(box.disabled){selected.delete(e.id);box.checked=false;}
  for(const [col,v]of previewValues(e).entries()){const cell=row.querySelector('[data-preview-column="'+col+'"]');if(cell&&!cell.querySelector('input'))cell.textContent=v;}
  row.className=sheetRowClass(e)+(selected.has(e.id)?'':' sheet-unused');updateSelection();
 };
 $('#schedule-preview').onchange=event=>{const box=event.target;if(box.dataset.useEntry===undefined)return;const e=previewEntries[Number(box.dataset.useEntry)];if(!validDap(e)){box.checked=false;return;}box.checked?selected.add(e.id):selected.delete(e.id);box.closest('tr').classList.toggle('sheet-unused',!box.checked);updateSelection();};
 for(const name of ['areaId','cycle','metricId'])form.elements[name].onchange=rebuild;
 form.elements.workYear.onchange=()=>{const y=Number(form.elements.workYear.value);if(!Number.isInteger(y)||y<1900||y>9998)return;form.elements.cycle.innerHTML='<option value="">Selecione</option>'+[y+'.1',y+'.2',(y+1)+'.1',(y+1)+'.2'].map(c=>'<option value="'+c+'">'+c+'</option>').join('');rebuild();};
 $('#schedule-cancel').onclick=schedulesPage;rebuild();
 bindForm(form,async values=>{if(!metric)throw Error('Selecione uma métrica.');await api('schedules',{latada:form.elements.latada.value,areaDates:Object.fromEntries(plots().map(a=>[a.id,pruning(a)])),metricId:metric.id,version:metric.version,workYear:Number(form.elements.workYear.value),areaId:Number(form.elements.areaId.value),cycle:form.elements.cycle.value,baseDate,selectedIds:[...selected],overrides:[...draftChanges.values()]});schedulesLatada=form.elements.latada.value;schedulesArea='';await schedulesPage();});
}
function areaLabelForSchedule(d){return 'Latada '+d[0]+' · '+d[1]+' · '+d[3];}
async function scheduleDetail(id){
 const r=await api('schedule?id='+id);if(view!=='apps')return;const s=r.snapshot;
 const parcel='L'+s.areaData[0]+'-'+s.areaData[1];
 const entries=s.entries.map(e=>({...e,...(r.apps.find(a=>a.metric_line===e.id)?.schedule||{}),selected:e.selected}));
 $('#content').innerHTML=sectionTitle('Campo / Produção / Fitossanitário','Programação '+code(r.id))+'<section class="panel"><div class="bar"><button id="schedule-back">Voltar para listagem</button><button id="schedule-export" class="excel-export" aria-label="Exportar XLSX" title="Exportar XLSX"><svg viewBox="0 0 32 32" width="27" height="27" aria-hidden="true"><rect x="11" y="3" width="19" height="26" rx="2" fill="#21a366"/><path d="M18 3h10a2 2 0 0 1 2 2v11H18z" fill="#33c481"/><path d="M18 11h10M18 16h10M18 21h10M23 6v20" stroke="#fff" stroke-width="1.2" opacity=".7"/><rect x="2" y="8" width="18" height="18" rx="2" fill="#107c41"/><path d="m7 12 7 10m0-10L7 22" stroke="white" stroke-width="2.4"/></svg></button></div><div class="invoice-summary schedule-summary">'+[['Ano de trabalho',r.work_year],['Parcela / área',s.areaName],['Ciclo',r.cycle],['Métrica',s.metricName],['Data de referência',date(s.baseDate)],['Criado por',r.created_by]].map(([k,v])=>'<div><small>'+esc(k)+'</small><strong data-record>'+esc(v||'')+'</strong></div>').join('')+'</div><p class="muted schedule-summary">Ajuste as doses e acompanhe a realização. As alterações não modificam a métrica original.</p>'+sheetTable([...scheduleCols,'Uso','Realização'],entries.map(e=>{const app=r.apps.find(a=>a.metric_line===e.id);return '<tr class="'+sheetRowClass(e)+(e.selected?'':' sheet-unused')+'">'+cells(scheduleValues(e,parcel))+'<td data-ui>'+(e.selected?'Usado':'Não usado')+'</td><td>'+(app?(allowed('apps.write')?'<select aria-label="Realização item '+app.id+'" data-status="'+app.id+'"><option data-ui '+(app.data[6]==='Realizado'?'selected':'')+'>Realizado</option><option data-ui '+(app.data[6]==='Não realizado'?'selected':'')+'>Não realizado</option></select><button type="button" data-save-status="'+app.id+'">Salvar</button><button type="button" data-edit-dose="'+app.id+'">Editar dose</button>':esc(app.data[6])):'—')+'</td></tr>';}))+'<p id="schedule-message" class="schedule-summary" role="status"></p></section>';
 $('#schedule-back').onclick=schedulesPage;
 for(const button of document.querySelectorAll('[data-edit-dose]'))button.onclick=()=>editScheduleDose(r,r.apps.find(a=>a.id===Number(button.dataset.editDose)));
 $('#schedule-export').onclick=()=>exportXlsx('Programação '+code(r.id),[...[[...scheduleCols,'Uso','Realização']],...entries.map(e=>[...scheduleValues(e,parcel),e.selected?'Usado':'Não usado',r.apps.find(a=>a.metric_line===e.id)?.data[6]||''])]);
 for(const button of document.querySelectorAll('[data-save-status]'))button.onclick=async()=>{const app=r.apps.find(a=>a.id===Number(button.dataset.saveStatus)),value=$('[data-status="'+app.id+'"]').value;button.disabled=true;try{await api('schedule-status',{scheduleId:r.id,appId:app.id,version:app.version,realization:value});app.version++;app.data[6]=value;$('#schedule-message').textContent='Realização salva.';}catch(e){$('#schedule-message').textContent=e.message;}finally{button.disabled=false}};
}

function editScheduleDose(schedule,app){
 const e=app.schedule;modal.classList.remove('product-dialog');
 modal.innerHTML='<form><h2>Editar dose</h2><p data-record>'+esc(e.productName||e.sourceProduct||'')+' · '+esc(e.unit)+' · '+esc(e.areaHa)+' ha</p><div class="grid">'+[['volume','Vol. (L/ha)'],['doseHa','Dose/ha'],['dose100','Dose/100L'],['unitPrice','Preço / L, kg ou un']].map(([key,label])=>input(key,label,['doseHa','dose100'].includes(key)?displayDose(e[key]):e[key]??'','inputmode="decimal" maxlength="30"')).join('')+'</div><p class="muted">Dose/ha preenchida tem prioridade sobre Dose/100L.</p><p id="dose-preview" role="status"></p><div class="error" role="alert"></div><div class="foot"><button type="button" data-act="close">Cancelar</button><button type="submit" class="primary">Salvar dose</button></div></form>';
 const form=modal.querySelector('form');function preview(){const values=Object.fromEntries(new FormData(form)),c=doseCalculations.calculateDose({...e,...values},e.areaHa);$('#dose-preview').textContent='Dose final/ha: '+(c.dose??'—')+' '+e.unit+' · Quantidade na área: '+(c.quantity??'—')+' '+e.unit+' · R$/ha: '+(c.costHa==null?'—':currency(Math.round(c.costHa*100)))+' · Custo total: '+(c.costTotal==null?'—':currency(Math.round(c.costTotal*100)));}
 form.oninput=preview;preview();bindForm(form,async values=>{await api('schedule-dose',{...values,scheduleId:schedule.id,appId:app.id,version:app.version});modal.close();await scheduleDetail(schedule.id)});modal.showModal();
}

