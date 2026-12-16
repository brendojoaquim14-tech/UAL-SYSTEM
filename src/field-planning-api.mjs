import {mechanicalWorkbook} from './mechanical-export.mjs';
import {can,deny} from './access.mjs';
import {stockQuery} from './stock-api.mjs';
import {baseUnit} from './dose-calculations.mjs';
import {applicationQuantity} from './stock.mjs';
import {excelWeek,mechanicalQuantity,isMechanicalForm} from './field-calculations.mjs';
import {productCode} from './product-families.mjs';
export async function fieldPlanningApi({action,req,db,me,b,post,out,q}){
 if(!['mechanical','mechanical-export','mechanical-settings','mechanical-planning-settings','mechanical-week-notes','purchase-planning'].includes(action))return null;
 const permission=action==='purchase-planning'?'planning.view':post?'apps.write':'apps.view';if(!can(me,permission))deny('Seu perfil não permite esta operação.',403);
 if(action==='mechanical-settings'&&post)return out(await db.saveMechanicalSettings(b,me.id));
 if(action==='mechanical-planning-settings'&&post)return out(await db.saveMechanicalPlanning(b,me.id));
 if(action==='mechanical-week-notes'&&post)return out(await db.saveMechanicalWeekNotes(b,me.id));
 if(post)deny('Método não permitido.',405);
 const params=new URL(req.url).searchParams,cycle=params.get('cycle')||'',area=params.get('areaId')||'';
 if(cycle&&!/^\d{4}\.[12]$/.test(cycle)||area&&!/^\d{1,10}$/.test(area))deny('Filtro inválido.');
 if(['mechanical','mechanical-export'].includes(action)){
  const from=params.get('from'),to=params.get('to'),latada=params.get('latada')||'';
  if(![from,to].every(s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s)||to<from||(Date.parse(to)-Date.parse(from))/86400000>31)deny('Selecione um intervalo de até 31 dias.');
  const rows=(await q(`SELECT a.id,a.version,a.schedule_id,a.data,a.schedule,s.cycle,s.area_id,s.snapshot->'areaData' AS area_data,s.snapshot->>'baseDate' AS pruning_date,s.snapshot->>'metricName' AS metric_name,p.id AS product_id,p.family_id,p.dose_number,root.family_number,COALESCE(m.version,0) AS settings_version,COALESCE(m.settings,'{}'::jsonb) AS settings,EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=a.id AND u.active=true) AS stock_consumed FROM apps a JOIN schedules s ON s.id=a.schedule_id LEFT JOIN products p ON p.id::text=a.data::jsonb->>2 LEFT JOIN products root ON root.id=COALESCE(p.family_id,p.id) LEFT JOIN mechanical_details m ON m.app_id=a.id WHERE a.data::jsonb->>0>=? AND a.data::jsonb->>0<=? AND (?='' OR s.cycle=?) AND (?='' OR s.area_id::text=?) AND (?='' OR EXISTS (SELECT 1 FROM areas ar WHERE ar.id=s.area_id AND ar.data::jsonb->>0=?)) ORDER BY a.data::jsonb->>0,s.area_id,a.id`,from,to,cycle,cycle,area,area,latada,latada).all()).results.map(r=>{const d=JSON.parse(r.data),entry={...r.schedule,date:d[0],notes:d[4]||''};return {id:r.id,version:r.version,scheduleId:r.schedule_id,cycle:r.cycle,areaId:r.area_id,areaData:r.area_data,pruningDate:r.pruning_date,metric:r.metric_name,code:r.product_id?productCode({id:r.product_id,family_id:r.family_id,dose_number:r.dose_number,family_number:r.family_number}):'',realization:d[6],entry,settings:r.settings,settingsVersion:r.settings_version,stockConsumed:r.stock_consumed,calculation:mechanicalQuantity(entry,r.settings)};}).filter(r=>r.realization!=='Não realizado'&&isMechanicalForm(r.entry.form));
  const planning=await q('SELECT capacity,version FROM mechanical_planning_settings WHERE id=1').first(),notes=(await q('SELECT area_id,cycle,rootstock,monitoring,notes,version FROM mechanical_week_notes WHERE week_date=?',from).all()).results;const data={rows,forms:[...new Set(rows.map(r=>r.entry.form||''))].sort(),from,to,capacity:Number(planning.capacity),planningVersion:planning.version,notes};
  if(action==='mechanical-export'){
   if(new Date(from+'T00:00:00Z').getUTCDay()!==1||Date.parse(to)-Date.parse(from)!==6*86400000)deny('Selecione uma semana completa.');
   const status=params.get('status')||'all';if(!['all','pending','done'].includes(status))deny('Realização inválida.');let forms=data.forms;
   if(params.has('forms')){try{forms=JSON.parse(params.get('forms'))}catch{deny('Formas inválidas.')}if(!Array.isArray(forms)||forms.length>500||forms.some(f=>typeof f!=='string'||!data.forms.includes(f)))deny('Formas inválidas.');}
   const file=await mechanicalWorkbook(data,{status,forms});return new Response(new Uint8Array(file),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="UAL-Pulverizacao-'+from+'.xlsx"','Cache-Control':'no-store'}});
  }return out(data);
 }
 if(action==='purchase-planning'){
  const products=(await q(stockQuery).all()).results.map(p=>({...p,data:JSON.parse(p.data),code:String(p.family_number||p.id).padStart(4,'0')}));
  const apps=(await q(`SELECT a.id,a.data,a.schedule,s.cycle,s.snapshot->'areaData' AS area_data,COALESCE(p.family_id,p.id) AS product_id FROM apps a LEFT JOIN schedules s ON s.id=a.schedule_id LEFT JOIN products p ON p.id::text=a.data::jsonb->>2 WHERE (?='' OR COALESCE(s.cycle,a.data::jsonb->>5)=?) AND NOT EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=a.id AND u.active=true) ORDER BY a.data::jsonb->>0,a.id`,cycle,cycle).all()).results;
  const byId=new Map(products.map(p=>[p.id,p]));for(const p of products)p.planningUnit=p.unit||baseUnit(p.data[5])?.unit||'';
  const requirements=[],warnings=[];
  for(const a of apps){const d=JSON.parse(a.data),p=byId.get(a.product_id),week=excelWeek(d[0]);if(!p||!week){warnings.push({appId:a.id,date:d[0],reason:!p?'Produto não encontrado':'Data inválida'});continue;}
   if(!p.planningUnit)p.planningUnit=baseUnit(a.schedule?.unit)?.unit||'';
   const result=applicationQuantity(a,a.area_data,p.planningUnit),parcel=a.area_data?'L'+a.area_data[0]+'-'+a.area_data[1]:'Área '+d[1];
   if(result.error)warnings.push({appId:a.id,date:d[0],product:p.data[0],reason:result.error});
   requirements.push({appId:a.id,productId:p.id,date:d[0],week,cycle:a.cycle||d[5]||'',parcel,quantity:result.error?null:result.quantity});
  }
  return out({products,requirements,warnings,asOf:new Date().toISOString(),weekSystem:'Excel WEEKNUM (domingo a sábado)'});
 }
 deny('Método não permitido.',405);
}
