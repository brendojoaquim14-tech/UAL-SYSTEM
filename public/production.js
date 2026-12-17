const crewRoles = {campo:'Líder / auxiliar de campo', lider:'Líder de equipe', colaborador:'Colaborador(a)'};
const productionHeaders = ['Data','Área','Válvula','Média de ruas','Variedade','Semana','Quantidade de ruas','Atividade','Valor unitário',...Object.values(crewRoles),'Total plantas/cachos','Outros','Frete','Total (R$)'];
const productionMoney = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const unitMoney = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:6});
const productionNumber = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:6});
const productionActivities = ['Abertura de poda','Poda','Limpeza de poda','1ª Desbrota','1ª Desfolha','1º Livramento','1ª Amarração','2ª Amarração','3ª Amarração','Contagem e Seleção de Cachos','Raleio','Retirada de Netos e Bifurcados','Serviços Gerais'];

function productionValues(r) {
 return [date(r.date),r.area,r.valves,productionNumber.format(r.average),r.variety,r.week,productionNumber.format(r.streets),r.activity,
  unitMoney.format(r.price),...Object.keys(crewRoles).map(role=>r[role]?.name||''),productionNumber.format(r.units),
  productionMoney.format(r.other),productionMoney.format(r.freight),productionMoney.format(r.total)];
}
function productionSelect(key,label,options,selected='',attrs='') {
 return '<label>'+esc(label)+'<select name="'+key+'" '+attrs+'><option value="">Selecione</option>'+
  options.map(([value,text])=>'<option value="'+esc(value)+'" '+(String(value)===String(selected)?'selected':'')+'>'+esc(text)+'</option>').join('')+'</select></label>';
}
function productionPage() {
 const isCrew=view==='crew', title=titles[view], editable=allowed(view+'.write');
 const headers=isCrew?['Função','Nome']:productionHeaders;
 const rows=isCrew?db.crew:db.production.entries;
 const values=isCrew?r=>[crewRoles[r.role],r.name]:productionValues;
 const edit=isCrew?editProductionCrew:editProductionEntry;
 const symbol='<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="5" y="2" width="17" height="20" rx="2" fill="#16834e"/><path d="M12 6h8m-8 4h8m-8 4h8m-8 4h8" stroke="#fff" opacity=".55"/><rect x="1" y="6" width="13" height="13" rx="1" fill="#09663c"/><path d="m4 9 6 7m0-7-6 7" stroke="white" stroke-width="1.7"/></svg>';
 $('#content').innerHTML='<div class="heading"><div class="titleline"><small>Campo / '+(isCrew?'Cadastro':'Produção')+'</small><h1>'+title+'</h1></div></div>'+
  '<section class="panel"><div class="bar"><input type="search" id="production-search" aria-label="Pesquisar" placeholder="'+(isCrew?'Pesquisar nome ou função':'Pesquisar área, atividade ou pessoa')+'"><div class="list-actions">'+
  '<button class="excel-export" id="production-export" aria-label="Exportar XLSX" title="Exportar XLSX">'+symbol+'</button>'+
  (editable?'<button class="primary" id="production-new">+ Novo</button>':'')+'</div></div><div id="production-list"></div></section>';
 function filteredRows() {
  const term=fold($('#production-search').value.trim());
  return term?rows.filter(r=>values(r).some(v=>fold(String(v)).includes(term))):rows;
 }
 let current=0;
 function listRows() {
  const filtered=filteredRows(), pages=Math.max(1,Math.ceil(filtered.length/50));
  const displayed=filtered.slice(current*50,current*50+50);
  $('#production-list').innerHTML=miniTable(editable?[...headers,'Ação']:headers,displayed.map(r=>
   '<tr>'+values(r).map(v=>'<td>'+esc(v)+'</td>').join('')+(editable?'<td><button class="mini" data-production-edit="'+r.id+'">Editar</button></td>':'')+'</tr>'))+
   (!filtered.length?'<p class="empty">'+(isCrew?'Nenhuma pessoa encontrada.':'Nenhum apontamento encontrado.')+'</p>':'')+
   (pages>1?'<div class="foot"><button id="production-prev" '+(current===0?'disabled':'')+'>Anterior</button><span>Página '+(current+1)+' de '+pages+'</span><button id="production-next" '+(current+1===pages?'disabled':'')+'>Próxima</button></div>':'');
  for(const button of document.querySelectorAll('[data-production-edit]')) button.onclick=()=>edit(displayed.find(r=>r.id===Number(button.dataset.productionEdit)));
  if(pages>1){$('#production-prev').onclick=()=>{current--;listRows()};$('#production-next').onclick=()=>{current++;listRows()};}
 }
 $('#production-search').oninput=()=>{current=0;listRows()};
 $('#production-export').onclick=()=>exportXlsx(title,[headers,...filteredRows().map(values)]);
 if(editable) $('#production-new').onclick=()=>edit();
 listRows();
}
function editProductionCrew(person={}) {
 dialog(person.id?'Editar integrante':'Novo integrante',
  productionSelect('role','Função',Object.entries(crewRoles),person.role,person.id?'disabled':'required')+
  input('name','Nome',person.name,'required maxlength="120"'),
  b=>api('crew',{...b,role:person.role||b.role,id:person.id,version:person.version}));
}
function editProductionEntry(row={}) {
 const {areas,crew,entries}=db.production;
 const day=row.date||todayLocal(),key=crypto.randomUUID();
 const plots=[...new Set(areas.map(a=>a.area))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}));
 const activities=[...new Set([...productionActivities,...entries.map(r=>r.activity)])].sort();
 const numeric=(name,label,places=6)=>input(name,label,row[name]??'', 'type="number" min="0" max="99999999.999999" step="'+(10**-places).toFixed(places)+'"');
 const member=role=>productionSelect(role,crewRoles[role],crew.filter(p=>p.role===role).map(p=>[p.id,p.name]),row[role]?.id);
 dialog(row.id?'Editar apontamento':'Novo apontamento de produção',
  input('date','Data',day,'type="date" required')+input('week','Semana',isoWeek(day),'readonly')+
  productionSelect('area','Área (latada)',plots.map(p=>[p,p]),row.area,'required')+
  '<fieldset id="production-valves"><legend>Válvulas</legend><div></div></fieldset>'+input('variety','Variedade','','readonly')+
  input('activity','Atividade',row.activity,'list="production-activities" maxlength="120" required')+
  '<datalist id="production-activities">'+activities.map(a=>'<option value="'+esc(a)+'"></option>').join('')+'</datalist>'+
  numeric('average','Média de ruas')+numeric('streets','Quantidade de ruas')+numeric('units','Total plantas/cachos')+
  member('campo')+member('lider')+member('colaborador')+numeric('price','Valor unitário (R$)')+
  numeric('other','Outros (R$)',2)+numeric('freight','Frete (R$)',2)+input('total','Total (R$)','','readonly'),
  b=>api('production',{...b,areaIds:selectedIds(),id:row.id,version:row.version,requestKey:key}));
 modal.classList.add('product-dialog');
 const form=modal.querySelector('form'), f=form.elements, valves= form.querySelector('#production-valves div');
 function selectedIds(){return [...valves.querySelectorAll('input:checked')].map(e=>Number(e.value))}
 function showVariety(){const ids=new Set(selectedIds());f.variety.value=[...new Set(areas.filter(a=>ids.has(a.id)).map(a=>a.variety))].join(', ')}
 function showValves(ids) {
  const available=areas.filter(a=>a.area===f.area.value);
  valves.innerHTML=available.length?available.map(a=>'<label class="check"><input type="checkbox" value="'+a.id+'" '+(ids.includes(a.id)?'checked':'')+'>'+esc(a.valve)+'</label>').join(' '):'Selecione a área';
  showVariety();
 }
 function total(){f.total.value=productionMoney.format(Number(f.units.value)*Number(f.price.value)+Number(f.other.value)+Number(f.freight.value))}
 f.area.onchange=()=>showValves([]);
 valves.onchange=showVariety;
 f.date.oninput=()=>{f.week.value=f.date.value?isoWeek(f.date.value):''};
 function suggestUnits(){f.units.value=Number((Number(f.average.value)*Number(f.streets.value)).toFixed(6));total()}
 f.average.oninput=f.streets.oninput=suggestUnits;
 for(const name of ['units','price','other','freight'])f[name].oninput=total;
 showValves(row.areaIds||[]);total();
}
