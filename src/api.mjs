import {productionApi} from './production.mjs';
import {fiscalApi} from './fiscal-api.mjs';
import {fieldPlanningApi} from './field-planning-api.mjs';
import {hash,passwordCheck} from './credentials.mjs';
import {schedulesApi} from './schedules-api.mjs';
import {experienceApi} from './experience.mjs';
import {permissionGroups,permissionKeys,can,deny} from './access.mjs';
import {operationsApi} from './operations-api.mjs';
import {stockApi} from './stock-api.mjs';
import {productCode} from './product-families.mjs';
import {readFileSync} from 'node:fs';
const SHEET_SELECTION=readFileSync(new URL('../public/sheet-selection.js',import.meta.url),'utf8');
const FISCAL_UI=readFileSync(new URL('../public/fiscal.js',import.meta.url),'utf8');
const PAGE=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const UI_DICTIONARY=Object.fromEntries(readFileSync(new URL('../public/ui-texts.tsv',import.meta.url),'utf8').trim().split('\n').map(line=>{const [key,...values]=line.split('\t');return [key,values]}));
const ITALIAN=JSON.parse(readFileSync(new URL('../public/ui-it.json',import.meta.url),'utf8'));
for(const [key,values]of Object.entries(UI_DICTIONARY))values.push(ITALIAN[key]||key);
const EXPERIENCE='const UI_DICTIONARY='+JSON.stringify(UI_DICTIONARY)+';\n'+readFileSync(new URL('../public/experience.js',import.meta.url),'utf8');
const WHITE_BRAND=readFileSync(new URL('../public/ual-grapes-white.svg',import.meta.url),'utf8');
const EXPERIENCE_CSS=readFileSync(new URL('../public/experience.css',import.meta.url),'utf8');
const CALCULATIONS=readFileSync(new URL('./dose-calculations.mjs',import.meta.url),'utf8');
const PRODUCTION_UI=readFileSync(new URL('../public/production.js',import.meta.url),'utf8');
const FIELD_VIEWS=readFileSync(new URL('../public/field-views.js',import.meta.url),'utf8');
const FIELD_CALCULATIONS=readFileSync(new URL('./field-calculations.mjs',import.meta.url),'utf8');
const FIELD_CSS=readFileSync(new URL('../public/field-views.css',import.meta.url),'utf8');
const SCHEDULES=readFileSync(new URL('../public/schedules.js',import.meta.url),'utf8');
const OPERATIONS=readFileSync(new URL('../public/operations.js',import.meta.url),'utf8');
const fields={products:['Produto','Carência','DAP máximo','Dose / ha','Dose/100L','Unid.','Dose','Calda (L/ha)','Composição','Classe','Alvo','Grupo','R$/LT','Dose ha²','R$/ha','Fornecedor','Tipo','Situação','Observações'],areas:['Latada','Válvula','Área (ha)','Variedade','Data de poda'],apps:['Data','Área','Produto','Responsável','Observações','Ciclo','Realização'],prunings:['Área','Ciclo','Data de poda']};
const roles=['Administrador','Operador','Consulta'];
const labels={products:'Produtos',areas:'Áreas',apps:'Aplicações',prunings:'Podas'};
const fail=(msg,status=400)=>{throw Object.assign(new Error(msg),{status})};
function dateOK(s){return /^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s}
function mondayPruning(value){if(value && new Date(value+'T00:00:00Z').getUTCDay()!==1)fail('A data de poda deve ser uma segunda-feira.');}
async function api(req,db,secure){

 const q=(s,...v)=>v.length?db.prepare(s).bind(...v):db.prepare(s);
 const action=new URL(req.url).pathname.slice(5);
 const post=req.method==='POST';
 if(post&&req.headers.get('origin')&&req.headers.get('origin')!==new URL(req.url).origin)fail('Origem inválida.',403);
 let b={};if(post){try{b=await req.json()}catch{fail('JSON inválido.')}if(!b||typeof b!=='object'||Array.isArray(b))fail('Requisição inválida.');}
 const token=(req.headers.get('cookie')||'').match(/(?:^|; )ual=([a-f0-9-]+)/)?.[1]||'';
 let me=await q('SELECT u.id,u.name,COALESCE(u.display_name,u.name) AS display_name,u.preferences,u.must_change_password,p.name AS role,u.profile_id,p.active,p.permissions,p.system_admin FROM users u JOIN sessions s ON s.uid=u.id JOIN profiles p ON p.id=u.profile_id WHERE token=? AND expires>?',token,Date.now()).first();
 if(me&&!me.active)me=null;
 if(me?.system_admin)me.permissions=permissionKeys;
 const out=(data,cookie)=>Response.json(data,{headers:{'Cache-Control':'no-store',...(cookie?{'Set-Cookie':'ual='+cookie+'; Path=/; HttpOnly; SameSite=Strict'+(secure?'; Secure':'')}:{})}});
 if(action==='session')return out({me,setup:!(await q('SELECT id FROM users LIMIT 1').first()),fields,permissionGroups});
 if(action==='setup')fail('O administrador inicial é configurado nas variáveis do serviço.',403);
 if(action==='login'&&post){const result=await db.login(b);return out({ok:true},result.token)}
 if(!me)fail('Entre para continuar.',401);
 if(me.must_change_password&&!['password','logout'].includes(action))throw Object.assign(new Error('Altere sua senha para acessar o sistema.'),{status:403,code:'PASSWORD_CHANGE_REQUIRED'});
 const experience=await experienceApi({action,req,me,b,post,q,out});if(experience)return experience;
 if(action==='logout'&&post){await q('DELETE FROM sessions WHERE token=?',token).run();return out({},'x; Max-Age=0')}
 if(action==='password'&&post)return out(await db.changePassword(b,me.id,token));


 if(action==='dashboard'&&!post){
  if(!can(me,'home.view'))fail('Seu perfil não permite visualizar o dashboard.',403);
  return out(await q('SELECT (SELECT count(*)::integer FROM areas) AS areas,(SELECT count(*)::integer FROM products WHERE family_id=id) AS products,(SELECT count(*)::integer FROM apps) AS apps').first());
 }
 if(action==='profiles'){
  // User managers may select existing profiles without being able to configure them.
  if(!can(me,'profiles.manage')&&(post||!can(me,'users.manage')))fail('Seu perfil não permite gerenciar perfis.',403);
  if(!post)return out((await q('SELECT p.*, (SELECT count(*)::integer FROM users u WHERE u.profile_id=p.id) AS user_count FROM profiles p ORDER BY p.id').all()).results);
  return out(await db.saveProfile(b,me.id));
 }
 if(action==='users'){
  if(!can(me,'users.manage'))fail('Seu perfil não permite gerenciar usuários.',403);
  if(!post)return out((await q('SELECT u.id,u.name,COALESCE(u.display_name,u.name) AS display_name,u.profile_id,u.version,u.must_change_password,p.name AS role,p.active FROM users u JOIN profiles p ON p.id=u.profile_id ORDER BY u.id').all()).results);
  let password;
  if(!b.id||b.pass!==undefined&&b.pass!==''){passwordCheck(b.pass);const salt=crypto.randomUUID();password={salt,hash:await hash(b.pass,salt)};}
  return out(await db.saveUser(b,me.id,password));
 }
 if(action==='audit'){
  if(!can(me,'audit.view'))fail('Seu perfil não permite consultar o log.',403);
  if(post)fail('Método não permitido.',405);
  return out((await q('SELECT * FROM audit ORDER BY id DESC').all()).results);
 }
 if(action==='product-family'&&post)return out(await db.renameFamily(b,me.id));
 if(action==='products'&&!post){if(!can(me,'products.view'))fail('Seu perfil não permite visualizar produtos.',403);return out((await q('SELECT p.id,p.data,p.version,p.family_id,p.dose_number,r.family_number FROM products p JOIN products r ON r.id=p.family_id ORDER BY r.family_number,p.dose_number').all()).results.map(r=>({...r,data:JSON.parse(r.data),product_code:productCode(r)})));}
 const production=await productionApi({action,db,me,b,post,out,q});if(production)return production;
 const schedules=await schedulesApi({action,req,db,me,b,post,out,q});if(schedules)return schedules;
 const fiscal=await fiscalApi({action,req,db,me,b,post,out,q});if(fiscal)return fiscal;
 const operation=await operationsApi({action,req,db,me,b,post,out,q});if(operation)return operation;
 const fieldOperation=await fieldPlanningApi({action,req,db,me,b,post,out,q});if(fieldOperation)return fieldOperation;
 const stockOperation=await stockApi({action,req,db,me,b,post,out,q});if(stockOperation)return stockOperation;
 if(!Object.hasOwn(fields,action))fail('Tela inexistente.',404);
 const permissionModule=action==='prunings'?'areas':action;
 if(!can(me,permissionModule+(post?'.write':'.view')))fail('Seu perfil não permite esta operação.',403);
 if(!post)return out((await q('SELECT id,data,version'+(action==='apps'?',schedule,schedule_id,EXISTS(SELECT 1 FROM stock_usage u WHERE u.app_id=apps.id AND u.active=true) AS stock_consumed':'')+' FROM '+action+' ORDER BY id').all()).results.map(r=>({...r,data:JSON.parse(r.data)})));
 if(action==='apps'&&Array.isArray(b.data)&&b.data.length===6)b.data.push('Realizado');
 const d=b.data;if(!Array.isArray(d)||d.length!==fields[action].length||d.some(v=>v!=null&&!['number','string'].includes(typeof v)||String(v??'').length>4000)||!String(d[0]??'').trim())fail('Revise os campos obrigatórios.');
 if(action==='prunings'){
 mondayPruning(d[2]);
 if(!Number.isSafeInteger(Number(d[0]))||Number(d[0])<1)fail('Selecione uma área cadastrada.');d[0]=String(Number(d[0]));
 if(!/^\d{4}\.[12]$/.test(String(d[1]))||!dateOK(d[2]))fail('Informe um ciclo válido e a data de poda.');
 if(!await q('SELECT id FROM areas WHERE id=?',d[0]).first())fail('Selecione uma área cadastrada.');
 if(b.id){const old=await q('SELECT data FROM prunings WHERE id=?',b.id).first();if(!old)fail('Poda inexistente.');const previous=JSON.parse(old.data);if(String(previous[0])!==String(d[0])||previous[1]!==d[1])fail('Área e ciclo da poda não podem ser alterados.');}
 }
 if(action==='areas'&&(!d[1]||!d[3]||!(Number(d[2])>0)||(d[4]&&!dateOK(d[4]))))fail('Revise os dados da área.');
 if(action==='areas'&&d[4]&&new Date(d[4]+'T00:00:00Z').getUTCDay()!==1){
  const previous=b.id&&await q('SELECT data FROM areas WHERE id=?',b.id).first();
  if(!previous||JSON.parse(previous.data)[4]!==d[4])mondayPruning(d[4]);
 }
 if(action==='areas'&&b.prunings!==undefined){
 if(!Array.isArray(b.prunings)||b.prunings.length!==4||new Set(b.prunings.map(p=>p?.cycle)).size!==4||
 b.prunings.some(p=>!p||!/^\d{4}\.[12]$/.test(p.cycle)||typeof p.date!=='string'||(p.date&&!dateOK(p.date))||!Number.isInteger(p.version)||p.version<0))fail('Revise as datas de poda por ciclo.');
 for(const pruning of b.prunings)mondayPruning(pruning.date);
 await db.saveAreaWithPrunings({id:b.id,version:b.version,data:d,prunings:b.prunings,actor:me.name});
 return out({});
 }
 if(action==='apps'){
 if(!['Realizado','Não realizado'].includes(d[6]))fail('Selecione Realizado ou Não realizado.');
 if(!/^\d{4}\.[12]$/.test(String(d[5])))fail('Selecione o ciclo da aplicação.');
 if(!dateOK(d[0])||!d[3])fail('Informe a data e o responsável.');
 if(!await q('SELECT id FROM areas WHERE id=?',d[1]).first()||!await q('SELECT id FROM products WHERE id=?',d[2]).first())fail('Selecione área e produto cadastrados.')
 }
 if(action==='apps'&&b.id)return out(await db.saveApplication(b,me.id));
 if(action==='products')return out(await db.saveProduct(b,me.id));
 if(b.id){const r=await q('UPDATE '+action+' SET data=?,actor=?,version=version+1 WHERE id=? AND version=?',JSON.stringify(d),me.name,b.id,b.version).run();if(!r.meta.changes)fail('Registro atualizado em outra sessão. Reabra a tela antes de editar.',409)}
 else await db.insertRecord(action,JSON.stringify(d),me.name);
 return out({})
}
export default {async fetch(req,env){
 try{const path=new URL(req.url).pathname;if(path.startsWith('/api/'))return await api(req,env.DB,new URL(req.url).protocol==='https:');if(path==='/production.js')return new Response(PRODUCTION_UI,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/sheet-selection.js')return new Response(SHEET_SELECTION,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/fiscal.js')return new Response(FISCAL_UI,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/field-views.js')return new Response(FIELD_VIEWS,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/field-calculations.mjs')return new Response(FIELD_CALCULATIONS,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/field-views.css')return new Response(FIELD_CSS,{headers:{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-store'}});if(path==='/experience.js')return new Response(EXPERIENCE,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/ual-grapes-white.svg')return new Response(WHITE_BRAND,{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-cache'}});if(path==='/experience.css')return new Response(EXPERIENCE_CSS,{headers:{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-store'}});if(path==='/dose-calculations.mjs')return new Response(CALCULATIONS,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/schedules.js')return new Response(SCHEDULES,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/operations.js')return new Response(OPERATIONS,{headers:{'content-type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});if(path==='/')return new Response(PAGE,{headers:{'content-type':'text/html; charset=utf-8','Cache-Control':'no-store'}});return new Response('',{status:404})}
 catch(e){if(e.code==='23505')e=Object.assign(new Error('Este cadastro já existe.'),{status:409});if(e.code==='23514')e=Object.assign(new Error('Revise os dados ou o limite de 1000 produtos.'),{status:409});return Response.json({... (e.code==='PASSWORD_CHANGE_REQUIRED'?{code:e.code}:{}),error:e.status?e.message:/UNIQUE/i.test(e.message)?'Este cadastro já existe.':/CHECK/i.test(e.message)?'Limite de 1000 produtos atingido.':'Falha ao processar a operação.'},{status:e.status||(/UNIQUE|CHECK/i.test(e.message)?409:500)})}
}};


export {hash,passwordCheck};





