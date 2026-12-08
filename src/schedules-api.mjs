import {can,deny} from './access.mjs';
export async function schedulesApi({action,req,db,me,b,post,out,q}){
 if(!['schedules','schedule','schedule-status','schedule-options'].includes(action))return null;
 if(!can(me,'apps'+(post?'.write':'.view')))deny('Seu perfil não permite esta operação.',403);
 const params=new URL(req.url).searchParams;
 if(action==='schedule-status'&&post)return out(await db.setScheduleStatus(b,me.id));
 if(action==='schedules'&&post)return out(await db.createSchedule(b,me.id));
 if(action==='schedule-options'&&!post){
  if(!['areas.view','products.view','metrics.view'].every(p=>can(me,p)))deny('Seu perfil não permite aplicar métricas.',403);
  return out({areas:(await q('SELECT id,data FROM areas ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)})),prunings:(await q('SELECT id,data FROM prunings ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)})),metrics:(await q('SELECT * FROM metrics ORDER BY id').all()).results,products:(await q('SELECT id,data FROM products ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)}))});
 }
 if(action==='schedule'&&!post){
  const s=await q('SELECT * FROM schedules WHERE id=?',Number(params.get('id'))).first();if(!s)deny('Programação não encontrada.',404);
  s.apps=(await q('SELECT id,metric_line,data,version,EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=apps.id AND u.active=true) AS stock_consumed FROM apps WHERE schedule_id=? ORDER BY id',s.id).all()).results.map(r=>({...r,data:JSON.parse(r.data)}));return out(s);
 }
 if(action==='schedules'&&!post){
  const page=Math.max(0,Math.min(1000000,Math.floor(Number(params.get('page'))||0))),term='%'+(params.get('q')||'').slice(0,150).replace(/[\\%_]/g,'\\$&')+'%',year=params.get('year')||'';
  const where=" WHERE (?='' OR work_year::text=?) AND (snapshot->>'metricName' ILIKE ? OR snapshot->>'areaName' ILIKE ? OR cycle ILIKE ? OR s.id::text ILIKE ?)";
  const args=[year,year,term,term,term,term];
  const total=(await q('SELECT count(*)::integer AS n FROM schedules s'+where,...args).first()).n;
  const rows=(await q("SELECT s.id,s.work_year,s.cycle,s.created_by,s.created_at,s.snapshot->>'areaName' AS area_name,s.snapshot->>'metricName' AS metric_name,(SELECT count(*)::integer FROM apps a WHERE a.schedule_id=s.id) AS total,(SELECT count(*)::integer FROM apps a WHERE a.schedule_id=s.id AND a.data::jsonb->>6='Realizado') AS done FROM schedules s"+where+' ORDER BY s.id DESC LIMIT 50 OFFSET ?',...args,page*50).all()).results;
  return out({rows,total,page});
 }
 deny('Método não permitido.',405);
}
