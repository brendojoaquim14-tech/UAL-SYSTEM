import {can,deny} from './access.mjs';
import {openCertificate,readCertificate,openAutomationPassword,fiscalVaultReady} from './fiscal-certificate.mjs';
import {fetchDistribution} from './fiscal-distribution.mjs';

const query=db=>(sql,...values)=>db.prepare(sql).bind(...values);
export async function runFiscalSync(db,{uid,password,automatic=false,fetcher=fetchDistribution}){
 const q=query(db),certificate=await q('SELECT encrypted FROM fiscal_certificates WHERE id=1').first();if(!certificate)deny('Cadastre primeiro o certificado A1 nas configurações fiscais.');
 const pfx=openCertificate(certificate.encrypted,password);let reserved=null,stage='certificate';
 try{
  readCertificate(pfx,password);const sync=await db.reserveFiscalSync(uid);reserved=sync.token;
  await q('UPDATE fiscal_sync SET last_attempt_at=now() WHERE id=1 AND lease_token=?',sync.token).run();
  stage='distribution';const result=await fetcher(pfx,password,sync.nsu);stage='import';let complete=0,summaries=0,events=0;
  if(['137','138'].includes(result.status)){
   if(!/^\d{15}$/.test(result.nsu)||!/^\d{15}$/.test(result.maxNsu)||result.nsu<sync.nsu||result.nsu>result.maxNsu)deny('Cursor da SEFAZ inconsistente. Consulta interrompida.',502);
   if(result.status==='138'&&result.nsu===sync.nsu)deny('A SEFAZ retornou lote sem avanço do cursor.',502);
   for(const d of result.documents){
    if(d.nsu>result.nsu)deny('Documento fora do intervalo de NSU retornado.',502);
    if(d.schema.startsWith('procNFe')){
     try{await db.importFiscal({file:Buffer.from(d.xml).toString('base64')},uid,automatic?'SEFAZ automática':'SEFAZ');complete++;}
     catch(error){
      if(error.status!==400||error.message!=='Item, quantidade ou valor unitário inválido no XML.')throw error;
      // Archive the original below before committing the batch cursor.
      console.warn(JSON.stringify({event:'fiscal-item-review',nsu:d.nsu,message:error.message}));
     }
    }
    const archived=await db.archiveFiscalDistribution(d,uid);if(archived.summary)summaries++;if(archived.event)events++;
   }
  }
  // NT 2014.002: a rejeicao 656 pode informar o ultNSU para retomar apos uma hora.
  // Esse cursor nao comprova que os documentos anteriores foram importados aqui.
  const recoveredCursor=result.status==='656'&&/^\d{15}$/.test(result.nsu||'')&&result.nsu>=sync.nsu&&(!result.maxNsu||/^\d{15}$/.test(result.maxNsu)&&result.nsu<=result.maxNsu);
  const cooldown=result.status!=='138'||result.nsu===result.maxNsu,nsu=['137','138'].includes(result.status)||recoveredCursor?result.nsu:sync.nsu;
  const saved=await q("UPDATE fiscal_sync SET nsu=?,lease_until=NULL,lease_token=NULL,next_at=CASE WHEN ? THEN now()+interval '1 hour' ELSE NULL END,last_status=?,last_message=?,last_success_at=CASE WHEN ? THEN now() ELSE last_success_at END WHERE id=1 AND lease_token=? RETURNING id",nsu,cooldown,result.status,result.message,['137','138'].includes(result.status),sync.token).first();if(!saved)deny('A consulta perdeu a reserva; consulte a situação antes de tentar novamente.',409);
  reserved=null;
  const months=(await q("SELECT left(document->>'issued',7) AS month,count(*)::integer AS total FROM fiscal_documents WHERE direction='recebida' AND document->>'issued'>='2026-10-01' AND document->>'issued'<'2027-01-01' GROUP BY 1 ORDER BY 1").all()).results;
  console.info(JSON.stringify({event:'fiscal-import-counts',months,status:result.status,more:!cooldown}));
  return {complete,summaries,events,status:result.status,message:result.message,more:!cooldown};
 }catch(error){error.fiscalStage=stage;throw error;}finally{pfx.fill(0);if(reserved)await q("UPDATE fiscal_sync SET lease_until=NULL,lease_token=NULL,next_at=now()+interval '1 hour',last_status='erro',last_message='Consulta interrompida; cursor preservado.' WHERE id=1 AND lease_token=?",reserved).run();}
}

export async function automaticFiscalStatus(db){const q=query(db),settings=await q('SELECT enabled,encrypted_password IS NOT NULL AS saved FROM fiscal_automation WHERE id=1').first(),sync=await q('SELECT nsu,next_at,lease_until,last_status,last_message,last_attempt_at,last_success_at FROM fiscal_sync WHERE id=1').first();return {...sync,enabled:!!settings?.enabled,configured:!!settings?.saved,vaultReady:fiscalVaultReady()};}

export async function runAutomaticFiscalSync(db,{fetcher=fetchDistribution}={}){
 const q=query(db),settings=await q('SELECT a.enabled,a.encrypted_password,a.configured_by,c.metadata FROM fiscal_automation a LEFT JOIN fiscal_certificates c ON c.id=1 WHERE a.id=1').first();
 if(!settings?.enabled||!settings.encrypted_password||!settings.metadata)return {enabled:false};
 // Release the legacy local parsing backoff once. Distribution cooldowns remain intact.
 await q("UPDATE fiscal_sync SET next_at=NULL,last_message='Retomando lote após correção de leitura.' WHERE id=1 AND last_status='erro' AND last_message='Falha ao importar XML do lote; o cursor foi preservado.' AND next_at >= '2026-12-15 17:22:43+00' AND next_at < '2026-12-15 17:22:44+00' AND lease_token IS NULL").run();
 const state=await q('SELECT next_at,lease_until,last_status,last_message FROM fiscal_sync WHERE id=1').first();if(new Date(state.next_at)>new Date()||new Date(state.lease_until)>new Date()){
  let secret,pfx;try{secret=openAutomationPassword(settings.encrypted_password,settings.metadata.fingerprint);const cert=await q('SELECT encrypted FROM fiscal_certificates WHERE id=1').first();pfx=openCertificate(cert.encrypted,secret.toString('utf8'));readCertificate(pfx,secret.toString('utf8'));console.info(JSON.stringify({event:'fiscal-local-check',valid:true}));}
  catch(error){const reason=error.status===400||error.status===409||error.status===503?error.message:'Falha ao validar configuração local.';console.error(JSON.stringify({event:'fiscal-local-check',valid:false,message:reason}));await q("UPDATE fiscal_sync SET last_message=? WHERE id=1",reason).run();}
  finally{secret?.fill(0);pfx?.fill(0);}
  return {enabled:true,waiting:true,nextAt:state.next_at,lastStatus:state.last_status,lastMessage:state.last_message};
 }
 let password;
 try{
  const user=await q('SELECT p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=?',settings.configured_by).first();if(!user?.active||!can(user,'fiscal.write'))deny('O responsável pela consulta automática precisa ter acesso fiscal ativo.',403);
  password=openAutomationPassword(settings.encrypted_password,settings.metadata.fingerprint);
  return {enabled:true,...await runFiscalSync(db,{uid:settings.configured_by,password:password.toString('utf8'),automatic:true,fetcher})};
 }catch(error){
  if(error.status===409&&error.message.includes('andamento')||error.status===429)return {enabled:true,waiting:true};
  console.error(JSON.stringify({event:'fiscal-sync-error',stage:error.fiscalStage||'configuration',status:error.status||500,message:([400,409].includes(error.status)?error.message:undefined)}));
  const message=error.fiscalStage==='import'?'Falha ao importar XML do lote; o cursor foi preservado.':error.fiscalStage==='distribution'?'Falha na comunicação ou resposta da SEFAZ.':error.status===403?'Consulta automática pausada: confira as permissões do responsável.':error.status===503?'Consulta automática pendente: configure a chave de proteção no servidor.':error.status===400||error.status===409?'Confira a senha, a validade e a configuração do certificado A1.':'Consulta interrompida; nova tentativa após o intervalo indicado.';
  await q("UPDATE fiscal_sync SET next_at=now()+interval '1 hour',last_status='erro',last_message=? WHERE id=1 AND (lease_until IS NULL OR lease_until<=now())",message).run();return {enabled:true,error:true,message};
 }finally{password?.fill(0)}
}

async function recoverLocalInvoices(db){
 const q=query(db);
 const config=await q('SELECT configured_by FROM fiscal_automation WHERE id=1 AND enabled').first();
 if(!config?.configured_by)return;
 const candidates=(await q(`SELECT DISTINCT ON (src.access_key) src.access_key,src.xml FROM (
   SELECT access_key,xml FROM incoming_invoices UNION ALL
   SELECT access_key,xml FROM fiscal_distributed WHERE schema_name LIKE 'procNFe%'
 ) src LEFT JOIN fiscal_documents f ON f.access_key=src.access_key
 WHERE src.access_key IS NOT NULL AND src.xml IS NOT NULL AND f.xml IS NULL ORDER BY src.access_key`).all()).results;
 let recovered=0;
 for(const row of candidates){try{await db.importFiscal({file:Buffer.from(row.xml).toString('base64')},config.configured_by,'Recuperação local');recovered++;}catch(error){if(![400,409].includes(error.status))throw error;console.warn(JSON.stringify({event:'fiscal-recovery-rejection',reason:error.message}));}}
 const months=(await q("SELECT left(document->>'issued',7) AS month,count(*)::integer AS total FROM fiscal_documents WHERE direction='recebida' GROUP BY 1 ORDER BY 1 DESC LIMIT 12").all()).results;
 console.info(JSON.stringify({event:'fiscal-recovery',candidates:candidates.length,recovered,months}));
}
export function startFiscalSyncWorker(db){let first=true;let stopped=false,timer=null,running=null;const schedule=delay=>{if(!stopped){timer=setTimeout(tick,delay);timer.unref?.();}};async function tick(){if(stopped)return;let more=false;try{if(first){first=false;await recoverLocalInvoices(db);}running=runAutomaticFiscalSync(db);const result=await running;more=!!result.more;console.info(JSON.stringify({event:'fiscal-sync-status',enabled:result.enabled,waiting:!!result.waiting,error:!!result.error,status:result.status||result.lastStatus||null,nextAt:result.nextAt||null,message:result.lastMessage||null,complete:result.complete||0,summaries:result.summaries||0,more}));}catch{console.error('Não foi possível verificar a consulta fiscal automática.');}finally{running=null;schedule(more?5000:60000);}}schedule(5000);return async()=>{stopped=true;clearTimeout(timer);if(running)await running;};}
