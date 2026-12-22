import {can,deny} from './access.mjs';
import {normalizeMetricDose,number,calculateDose,cataloguePrice} from './dose-calculations.mjs';
import {dateOK} from './nfe.mjs';
import {productCode} from './product-families.mjs';

export const areaLabel=d=>`Latada ${d[0]} · ${d[1]} · ${d[3]}`;
const conflict=()=>deny('Registro atualizado em outra sessão. Reabra a programação.',409);
async function actor(c,uid){const u=(await c.query('SELECT u.id,u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[uid])).rows[0];if(!u?.active||!can(u,'apps.write'))deny('Seu perfil não permite esta operação.',403);return u;}
const audit=(c,u,action,id,before,after)=>c.query('INSERT INTO audit(actor,action,entity,record,previous,current) VALUES($1,$2,$3,$4,$5,$6)',[u.name,action,'Programações fitossanitárias',id,before?JSON.stringify(before):null,JSON.stringify(after)]);

async function createAreaSchedule(c,b,uid){
  const user=await actor(c,uid);
  if(!['metrics.view','areas.view','products.view'].every(p=>can(user,p)))deny('Seu perfil não permite aplicar métricas.',403);
  const metric=(await c.query('SELECT * FROM metrics WHERE id=$1 FOR SHARE',[b.metricId])).rows[0];
  if(!metric||!metric.active)deny('Selecione uma métrica ativa.');if(metric.version!==b.version)conflict();
  if(metric.reference!=='poda')deny('Salve a métrica com referência em Poda (DAP) antes de usar.');
  const year=b.workYear??Number(String(b.cycle).slice(0,4));
  if(!Number.isInteger(year)||year<1900||year>9998||!Number.isSafeInteger(b.areaId)||!/^\d{4}\.[12]$/.test(b.cycle)||![year,year+1].includes(Number(b.cycle.slice(0,4))))deny('Selecione ano, área e ciclo válidos.');
  const area=(await c.query('SELECT data FROM areas WHERE id=$1 FOR SHARE',[b.areaId])).rows[0];if(!area)deny('Área inexistente.');
  const areaData=JSON.parse(area.data),areaHa=Number(areaData[2]);if(!(areaHa>0))deny('Confira a área em hectares.');
  let baseDate=b.baseDate;
  if(metric.reference==='poda')baseDate=JSON.parse((await c.query('SELECT data FROM prunings WHERE data::jsonb->>0=$1 AND data::jsonb->>1=$2 FOR SHARE',[String(b.areaId),b.cycle])).rows[0]?.data||'[]')[2];
  if(!dateOK(baseDate))deny(metric.reference==='poda'?'Cadastre a poda desta área e ciclo.':'Informe a data de colheita.');
  if(metric.reference==='poda'&&b.baseDate!==undefined&&b.baseDate!==baseDate)deny('A data de poda mudou. Reabra a prévia antes de salvar.',409);
  const selection=b.selectedIds??metric.entries.map(e=>e.id);
  if(!Array.isArray(selection)||!selection.length||selection.length>2000||selection.some(x=>typeof x!=='string')||new Set(selection).size!==selection.length||selection.some(id=>!metric.entries.some(e=>e.id===id)))deny('Selecione os itens que deseja usar na programação.');
  const overrides=b.overrides??[];
  if(!Array.isArray(overrides)||overrides.length>2000)deny('Revise os ajustes da programação.');
  const changes=new Map(),allowedKeys=['id','dap','volume','doseHa','dose100','unitPrice'];
  for(const row of overrides){
   if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.id!=='string'||changes.has(row.id)||!metric.entries.some(e=>e.id===row.id)||Object.keys(row).some(k=>!allowedKeys.includes(k)))deny('Revise os ajustes da programação.');
   if(Object.hasOwn(row,'dap')&&row.dap!==null&&(!Number.isInteger(row.dap)||row.dap< -730||row.dap>1460))deny('Informe um DAP inteiro entre -730 e 1460.');
   for(const key of ['volume','doseHa','dose100','unitPrice'])if(Object.hasOwn(row,key)&&(typeof row[key]!=='string'||row[key].length>30||row[key].trim()!==''&&number(row[key])===null))deny('Informe valores válidos para as doses, a calda e o preço.');
   changes.set(row.id,row);
  }
  const chosen=new Set(selection),products=(await c.query('SELECT p.id,p.data,p.family_id,p.dose_number,r.family_number FROM products p LEFT JOIN products r ON r.id=COALESCE(p.family_id,p.id) FOR SHARE OF p')).rows;
  const entries=metric.entries.map(original=>{
   const adjustment=changes.get(original.id)||{},e=normalizeMetricDose({...original,...adjustment}),p=products.find(p=>p.id===e.productId),d=p?JSON.parse(p.data):[];
   if(e.unitPrice===undefined&&cataloguePrice(d)!=='')e.unitPrice=cataloguePrice(d);
   if(chosen.has(e.id)){
    if(!['volume','doseHa','dose100'].some(k=>Object.hasOwn(adjustment,k))&&number(e.dose)!==number(original.dose))deny('As doses da métrica precisam ser recalculadas. Confira e salve a métrica.');
    if(!Number.isInteger(e.dap))deny('Preencha o DAP dos itens selecionados.');
    if(!p)deny('Vincule os produtos dos itens selecionados.');
    if(e.dose===''||e.dose==null||!e.unit)deny('Confira a dose e a unidade dos itens selecionados.');
    const calc=calculateDose(e,areaHa);if(calc.quantity===null||calc.stockQuantity===null)deny('Confira a dose e a unidade dos itens selecionados.');
   }
   let date='';if(Number.isInteger(e.dap)){const dt=new Date(baseDate+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()+e.dap);date=dt.toISOString().slice(0,10);if(chosen.has(e.id)&&!dateOK(date))deny('Data calculada fora do intervalo permitido.');}
   return {...e,selected:chosen.has(e.id),date,productName:d[0]||e.sourceProduct||'',productCode:p?productCode(p):e.sourceCode||'',group:e.group??d[11]??'',class:d[9]||'',target:d[10]||'',costHa:calculateDose(e).costHa,areaHa,metricName:metric.name,metricVersion:metric.version,reference:metric.reference,baseDate};
  });
  await c.query('LOCK TABLE apps IN EXCLUSIVE MODE');
  if((await c.query('SELECT id FROM schedules WHERE metric_id=$1 AND area_id=$2 AND cycle=$3',[metric.id,b.areaId,b.cycle])).rows.length||(await c.query('SELECT id FROM apps WHERE metric_id=$1 AND data::jsonb->>1=$2 AND data::jsonb->>5=$3 LIMIT 1',[metric.id,String(b.areaId),b.cycle])).rows.length)deny('Esta métrica já possui uma programação nesta área e ciclo.',409);
  const snapshot={metricName:metric.name,metricVersion:metric.version,reference:metric.reference,baseDate,areaData,areaName:areaLabel(areaData),areaHa,responsible:user.name,createdById:user.id,metricEntries:metric.entries,entries};
  const schedule=(await c.query('INSERT INTO schedules(work_year,area_id,cycle,metric_id,snapshot,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[year,b.areaId,b.cycle,metric.id,JSON.stringify(snapshot),user.name])).rows[0];
  let id=(await c.query('SELECT COALESCE(MAX(id),0) AS id FROM apps')).rows[0].id;
  for(const e of entries.filter(e=>e.selected)){
   const data=[e.date,String(b.areaId),String(e.productId),snapshot.responsible,e.notes||'',b.cycle,'Realizado'];
   await c.query('INSERT INTO apps(id,data,actor,schedule,metric_id,metric_line,schedule_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[++id,JSON.stringify(data),user.name,JSON.stringify(e),metric.id,e.id,schedule.id]);
  }
  await audit(c,user,'Inclusão',schedule.id,null,{...snapshot,workYear:year,cycle:b.cycle});
  return {id:schedule.id,count:selection.length};
 }
export function createScheduleStore(transaction){return {
 async createSchedule(b,uid){return transaction(async c=>{
  if(b.latada===undefined)return createAreaSchedule(c,b,uid);
  const areas=(await c.query("SELECT id FROM areas WHERE data::jsonb->>0=$1 ORDER BY id FOR SHARE",[String(b.latada)])).rows;
  const dates=b.areaDates||{};
  if(!areas.length||areas.length!==Object.keys(dates).length||areas.some(a=>!dateOK(dates[a.id])))deny('Confira a data de poda de cada válvula da latada neste ciclo.');
  const ids=[];
  for(const a of areas){const result=await createAreaSchedule(c,{...b,areaId:a.id,baseDate:dates[a.id]},uid);ids.push(result.id);}
  return {ids};
 })},
 async setScheduleApplication(b,uid){return transaction(async c=>{
  const user=await actor(c,uid);
  const keys=['doseHa','dose100','volume','unitPrice'];
  if(Object.keys(b).some(k=>!['scheduleId','appId','version','realization','notes',...keys].includes(k)))deny('Revise os campos da aplicação.');
  if(!['Realizado','Não realizado'].includes(b.realization))deny('Selecione Realizado ou Não realizado.');
  if(typeof b.notes!=='string'||b.notes.length>2000)deny('Informe uma observação de até 2000 caracteres.');
  const old=(await c.query('SELECT * FROM apps WHERE id=$1 AND schedule_id=$2 FOR UPDATE',[b.appId,b.scheduleId])).rows[0];
  if(!old)deny('Item da programação não encontrado.',404);if(old.version!==b.version)conflict();
  const next=normalizeMetricDose(old.schedule),data=JSON.parse(old.data),beforeData=[...data];
  for(const key of keys){const value=b[key];if(typeof value!=='string'||value.length>30||(value.trim()!==''&&number(value)===null))deny('Informe valores válidos para as doses, a calda e o preço.');next[key]=value.trim();}
  const doseChanged=keys.some(key=>String(next[key])!==String(old.schedule[key]??''));
  const statusChanged=data[6]!==b.realization,notesChanged=(data[4]||'')!==b.notes;
  if((doseChanged||statusChanged)&&(await c.query('SELECT app_id FROM stock_usage WHERE app_id=$1 AND active=true',[old.id])).rows.length)deny('Estorne a baixa de estoque antes de alterar a aplicação.');
  const calculation=calculateDose(next,next.areaHa);
  if(doseChanged&&(!(calculation.dose>0)||!Number.isFinite(calculation.quantity)||calculation.stockQuantity===null||calculation.costTotal!==null&&!Number.isFinite(calculation.costTotal)))deny('Confira a dose, a unidade e a área da aplicação.');
  if(!doseChanged&&!statusChanged&&!notesChanged)return {ok:true,version:old.version,entry:old.schedule,realization:data[6],calculation};
  if(doseChanged){next.dose=String(calculation.dose);next.costHa=calculation.costHa;}
  else {next.dose=old.schedule.dose;next.costHa=old.schedule.costHa;}
  next.notes=b.notes;data[4]=b.notes;data[6]=b.realization;
  await c.query('UPDATE apps SET schedule=$1,data=$2,actor=$3,version=version+1 WHERE id=$4',[JSON.stringify(next),JSON.stringify(data),user.name,old.id]);
  await audit(c,user,'Alteração de aplicação',b.scheduleId,{appId:old.id,schedule:old.schedule,data:beforeData},{appId:old.id,schedule:next,data});
  return {ok:true,version:old.version+1,entry:next,realization:data[6],calculation};
 })},
 async setScheduleDose(b,uid){return transaction(async c=>{
  const user=await actor(c,uid);
  const old=(await c.query('SELECT * FROM apps WHERE id=$1 AND schedule_id=$2 FOR UPDATE',[b.appId,b.scheduleId])).rows[0];
  if(!old)deny('Item da programação não encontrado.',404);if(old.version!==b.version)conflict();
  if((await c.query('SELECT app_id FROM stock_usage WHERE app_id=$1 AND active=true',[old.id])).rows.length)deny('Estorne a baixa de estoque antes de alterar a dose.');
  const next={...old.schedule};
  for(const key of ['doseHa','dose100','volume','unitPrice']){
   const value=b[key];if(typeof value!=='string'||value.length>30||(value.trim()!==''&&number(value)===null))deny('Informe valores válidos para as doses, a calda e o preço.');next[key]=value.trim();
  }
  const result=calculateDose(next,next.areaHa);
  if(!(result.dose>0)||!Number.isFinite(result.quantity)||result.stockQuantity===null||result.costTotal!==null&&!Number.isFinite(result.costTotal))deny('Confira a dose, a unidade e a área da aplicação.');
  next.dose=String(result.dose);next.costHa=result.costHa;
  await c.query('UPDATE apps SET schedule=$1,actor=$2,version=version+1 WHERE id=$3',[JSON.stringify(next),user.name,old.id]);
  await audit(c,user,'Ajuste de dose',b.scheduleId,{appId:old.id,schedule:old.schedule},{appId:old.id,schedule:next});return {ok:true,version:old.version+1,calculation:result};
 })},
 async setScheduleStatus(b,uid){return transaction(async c=>{
  const user=await actor(c,uid);
  if(!['Realizado','Não realizado'].includes(b.realization))deny('Selecione Realizado ou Não realizado.');
  const old=(await c.query('SELECT * FROM apps WHERE id=$1 AND schedule_id=$2 FOR UPDATE',[b.appId,b.scheduleId])).rows[0];
  if(!old)deny('Item da programação não encontrado.',404);if(old.version!==b.version)conflict();
  const data=JSON.parse(old.data),before=[...data];
  if(data[6]!==b.realization&&(await c.query('SELECT app_id FROM stock_usage WHERE app_id=$1 AND active=true',[old.id])).rows.length)deny('Estorne a baixa de estoque antes de alterar a realização.');
  data[6]=b.realization;
  await c.query('UPDATE apps SET data=$1,actor=$2,version=version+1 WHERE id=$3',[JSON.stringify(data),user.name,old.id]);
  await audit(c,user,'Realização',b.scheduleId,{appId:old.id,realization:before[6]},{appId:old.id,realization:data[6]});return {ok:true};
 })}
};}

export async function migrateSchedules(c){
 const rows=(await c.query('SELECT * FROM apps WHERE schedule IS NOT NULL AND schedule_id IS NULL ORDER BY id')).rows;
 const groups=new Map();for(const r of rows){r.data=JSON.parse(r.data);const key=JSON.stringify([r.metric_id,r.data[1],r.data[5]]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 for(const rows of groups.values()){
  const first=rows[0],area=(await c.query('SELECT data FROM areas WHERE id=$1',[Number(first.data[1])])).rows[0];if(!area||!/^\d{4}\.[12]$/.test(first.data[5]))continue;
  const areaData=JSON.parse(area.data),entries=[];
  for(const r of rows){const p=(await c.query('SELECT data FROM products WHERE id=$1',[Number(r.data[2])])).rows[0];entries.push({...r.schedule,id:r.metric_line||'legacy-'+r.id,selected:true,date:r.data[0],productName:r.schedule.productName||(p?JSON.parse(p.data)[0]:r.schedule.sourceProduct)||'',productCode:r.schedule.productCode||r.schedule.sourceCode||''});}
  const snapshot={metricName:first.schedule.metricName||'Programação anterior',metricVersion:first.schedule.metricVersion,reference:first.schedule.reference,baseDate:first.schedule.baseDate,areaData,areaName:areaLabel(areaData),areaHa:first.schedule.areaHa??Number(areaData[2]),responsible:first.data[3],entries,legacy:true};
  const saved=(await c.query('INSERT INTO schedules(work_year,area_id,cycle,metric_id,snapshot,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[Number(first.data[5].slice(0,4)),Number(first.data[1]),first.data[5],first.metric_id,JSON.stringify(snapshot),first.actor||'Migração'])).rows[0];
  for(const r of rows)await c.query('UPDATE apps SET schedule_id=$1 WHERE id=$2',[saved.id,r.id]);
 }
}

