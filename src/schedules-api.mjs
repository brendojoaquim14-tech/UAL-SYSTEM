import {productCode} from './product-families.mjs';
import {can,deny} from './access.mjs';
export async function schedulesApi({action,req,db,me,b,post,out,q}){
 if(!['schedules','schedule','schedule-status','schedule-options','schedule-filters','schedule-dose','schedule-applications','schedule-application'].includes(action))return null;
 if(!can(me,'apps'+(post?'.write':'.view')))deny('Seu perfil não permite esta operação.',403);
 const params=new URL(req.url).searchParams;
 if(action==='schedule-application'&&post)return out(await db.setScheduleApplication(b,me.id));
 if(action==='schedule-dose'&&post)return out(await db.setScheduleDose(b,me.id));
 if(action==='schedule-status'&&post)return out(await db.setScheduleStatus(b,me.id));
 if(action==='schedules'&&post)return out(await db.createSchedule(b,me.id));
 if(action==='schedule-options'&&!post){
  if(!['areas.view','products.view','metrics.view'].every(p=>can(me,p)))deny('Seu perfil não permite aplicar métricas.',403);
  return out({areas:(await q('SELECT id,data FROM areas ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)})),prunings:(await q('SELECT id,data FROM prunings ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)})),metrics:(await q('SELECT * FROM metrics ORDER BY id').all()).results,products:(await q('SELECT p.id,p.data,p.family_id,p.dose_number,r.family_number FROM products p JOIN products r ON r.id=p.family_id ORDER BY r.family_number,p.dose_number').all()).results.map(r=>({...r,data:JSON.parse(r.data),product_code:productCode(r)}))});
 }
 if(action==='schedule'&&!post){
  const s=await q('SELECT * FROM schedules WHERE id=?',Number(params.get('id'))).first();if(!s)deny('Programação não encontrada.',404);
  s.apps=(await q('SELECT id,metric_line,data,schedule,version,EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=apps.id AND u.active=true) AS stock_consumed FROM apps WHERE schedule_id=? ORDER BY id',s.id).all()).results.map(r=>({...r,data:JSON.parse(r.data)}));return out(s);
 }
 if(action==='schedule-filters'&&!post){
  const areas=(await q('SELECT id,data FROM areas ORDER BY id').all()).results.map(r=>{const d=JSON.parse(r.data);return {id:r.id,latada:String(d[0]??''),valve:String(d[1]??''),hectares:d[2],variety:String(d[3]??''),name:'Latada '+d[0]+' · '+d[1]+' · '+d[3]}});
  const prunings=(await q("SELECT data::jsonb->>0 AS area_id,data::jsonb->>1 AS cycle,data::jsonb->>2 AS date FROM prunings UNION SELECT area_id::text,cycle,CASE WHEN snapshot->>'reference'='poda' THEN snapshot->>'baseDate' ELSE snapshot->>'pruningDate' END FROM schedules").all()).results;
  return out({areas,prunings});
 }

 if(action==='schedule-applications'&&!post){
  const latada=params.get('latada')||'';
  const fromWeek=Number(params.get('fromWeek')||0);if(!Number.isInteger(fromWeek)||fromWeek<0||fromWeek>53)deny('Semana inválida.');
  const term='%'+(params.get('q')||'').slice(0,150).replace(/[\\%_]/g,'\\$&')+'%',cycle=params.get('cycle')||'',area=params.get('areaId')||'',pruning=params.get('pruningDate')||'';
  const poda="CASE WHEN s.snapshot->>'reference'='poda' THEN s.snapshot->>'baseDate' ELSE s.snapshot->>'pruningDate' END";
  const rows=(await q("SELECT a.id,a.version,a.schedule_id,a.schedule AS entry,a.data,p.id AS product_id,p.family_id,p.dose_number,root.family_number,s.cycle,s.created_by,s.snapshot->>'areaName' AS area_name,s.snapshot->>'metricName' AS metric_name,s.snapshot->'areaData' AS area_data,"+poda+" AS pruning_date FROM apps a JOIN schedules s ON s.id=a.schedule_id LEFT JOIN products p ON p.id::text=a.data::jsonb->>2 LEFT JOIN products root ON root.id=COALESCE(p.family_id,p.id) WHERE (?=0 OR (floor((((a.data::jsonb->>0)::date - date_trunc('year',(a.data::jsonb->>0)::date)::date) + EXTRACT(DOW FROM date_trunc('year',(a.data::jsonb->>0)::date)))/7)+1)>=?) AND (?='' OR s.cycle=?) AND (?='' OR s.area_id::text=?) AND (?='' OR EXISTS (SELECT 1 FROM areas ar WHERE ar.id=s.area_id AND ar.data::jsonb->>0=?)) AND (?='' OR "+poda+"=?) AND (s.snapshot->>'metricName' ILIKE ? OR s.snapshot->>'areaName' ILIKE ? OR s.cycle ILIKE ? OR s.id::text ILIKE ? OR a.schedule->>'productName' ILIKE ? OR CONCAT(LPAD(COALESCE(root.family_number,p.family_id,p.id)::text,GREATEST(4,LENGTH(COALESCE(root.family_number,p.family_id,p.id)::text)),'0'),'.',COALESCE(p.dose_number,1)) ILIKE ? OR a.schedule->>'form' ILIKE ? OR a.data::jsonb->>6 ILIKE ?) ORDER BY a.data::jsonb->>0,s.id,a.id",fromWeek,fromWeek,cycle,cycle,area,area,latada,latada,pruning,pruning,term,term,term,term,term,term,term,term).all()).results.map(r=>{const data=JSON.parse(r.data);const {data:unused,product_id,family_id,dose_number,family_number,...rest}=r;return {...rest,entry:{...r.entry,date:data[0],notes:data[4]||'',productCode:product_id?productCode({id:product_id,family_id,dose_number,family_number}):''},realization:data[6]||'Não realizado'}});
  return out({rows,total:rows.length});
 }
 if(action==='schedules'&&!post){
  const term='%'+(params.get('q')||'').slice(0,150).replace(/[\\%_]/g,'\\$&')+'%',year=params.get('year')||'',cycle=params.get('cycle')||'',area=params.get('areaId')||'',pruning=params.get('pruningDate')||'';
  const poda="CASE WHEN snapshot->>'reference'='poda' THEN snapshot->>'baseDate' ELSE snapshot->>'pruningDate' END";
  const where=" WHERE (?='' OR work_year::text=?) AND (?='' OR cycle=?) AND (?='' OR area_id::text=?) AND (?='' OR "+poda+"=?) AND (snapshot->>'metricName' ILIKE ? OR snapshot->>'areaName' ILIKE ? OR cycle ILIKE ? OR s.id::text ILIKE ?)";
  const args=[year,year,cycle,cycle,area,area,pruning,pruning,term,term,term,term];
  const rows=(await q("SELECT s.id,s.work_year,s.cycle,s.created_by,s.created_at,s.snapshot->>'areaName' AS area_name,s.snapshot->>'metricName' AS metric_name,"+poda+" AS pruning_date,(SELECT count(*)::integer FROM apps a WHERE a.schedule_id=s.id) AS total,(SELECT count(*)::integer FROM apps a WHERE a.schedule_id=s.id AND a.data::jsonb->>6='Realizado') AS done FROM schedules s"+where+' ORDER BY s.id DESC',...args).all()).results;
  return out({rows,total:rows.length});
 }
 deny('Método não permitido.',405);
}

