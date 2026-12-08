import {can,deny} from './access.mjs';
import {mechanicalQuantity} from './field-calculations.mjs';
export function createMechanicalStore(transaction){return {async saveMechanicalSettings(b,uid){return transaction(async c=>{
 const user=(await c.query('SELECT u.name,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[uid])).rows[0];if(!user?.active||!can(user,'apps.write'))deny('Seu perfil não permite esta operação.',403);
 const app=(await c.query('SELECT * FROM apps WHERE id=$1 FOR UPDATE',[b.appId])).rows[0];if(!app?.schedule_id)deny('Aplicação não encontrada.',404);
 const old=(await c.query('SELECT * FROM mechanical_details WHERE app_id=$1',[b.appId])).rows[0];if(app.version!==b.appVersion||(old?.version||0)!==b.version)deny('A aplicação foi atualizada. Reabra a ordem.',409);
 const s=b.settings;if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).some(k=>!['operations','nozzles','tractor','implement','pressure','nozzleType','operator','gear','bar'].includes(k)))deny('Revise os dados da ordem.');
 if(!Number.isInteger(s.operations)||s.operations<1||s.operations>100||s.nozzles!==null&&(!Number.isInteger(s.nozzles)||s.nozzles<1||s.nozzles>200))deny('Informe operações de 1 a 100 e bicos de 1 a 200.');
 for(const k of ['tractor','implement','pressure','nozzleType','operator','gear','bar'])if(typeof s[k]!=='string'||s[k].length>150)deny('Revise os dados do equipamento.');
 if((s.operations!==(old?.settings.operations||1)||s.nozzles!==(old?.settings.nozzles??null))&&(await c.query('SELECT app_id FROM stock_usage WHERE app_id=$1 AND active=true',[app.id])).rows.length)deny('Estorne a baixa antes de alterar o preparo.');
 const version=(old?.version||0)+1;
 await c.query('INSERT INTO mechanical_details(app_id,settings,version,actor) VALUES($1,$2,$3,$4) ON CONFLICT(app_id) DO UPDATE SET settings=EXCLUDED.settings,version=EXCLUDED.version,actor=EXCLUDED.actor,updated_at=now()',[app.id,JSON.stringify(s),version,user.name]);
 await c.query('INSERT INTO audit(actor,action,entity,record,previous,current) VALUES($1,$2,$3,$4,$5,$6)',[user.name,'Configuração de preparo','Pulverização mecânica',app.id,old?JSON.stringify(old.settings):null,JSON.stringify(s)]);
 return {ok:true,version,settings:s,calculation:mechanicalQuantity(app.schedule,s)};
 })}};}
