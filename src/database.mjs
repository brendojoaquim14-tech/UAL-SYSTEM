import {nfseStore} from './nfse.mjs';
import {productionStore, initializeProduction} from './production.mjs';
import {createFiscalStore,migrateFiscalReferences} from './fiscal-store.mjs';
import {createMechanicalStore} from './mechanical-store.mjs';
import {createScheduleStore,migrateSchedules} from './schedules.mjs';
import {defaultProfiles} from './access.mjs';
import {createAccessStore} from './access-store.mjs';
import {createOperationsStore} from './operations-store.mjs';
import {createStockStore} from './stock.mjs';
import {initializeFamilies,initializeFamilyNumbers,createProductStore} from './product-families.mjs';
import {seedReferenceMetric,activateReferenceMetric} from './metric-seed.mjs';
import {readFileSync} from 'node:fs';
import {hash,passwordCheck} from './credentials.mjs';

export function createDatabase(pool){
 function prepare(sql,args=[]){
  let index=0;
  const text=sql.replace(/\?/g,()=>'$'+(++index));
  return {
   text, args,
   bind:(...values)=>prepare(sql,values),
   async run(){const r=await pool.query(text,args);return {meta:{changes:r.rowCount}}},
   async all(){return {results:(await pool.query(text,args)).rows}},
   async first(){return (await pool.query(text,args)).rows[0]||null}
  };
 }
 async function transaction(callback){
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const result=await callback(client);
   await client.query('COMMIT');
   return result;
  }catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release()}
 }
 return {
  ...nfseStore(transaction),
  ...productionStore(transaction),
  ...createAccessStore(transaction),
  ...createFiscalStore(transaction),
  ...createOperationsStore(transaction),
  ...createScheduleStore(transaction),
  ...createStockStore(transaction),
  ...createMechanicalStore(transaction),
  ...createProductStore(transaction),
  prepare,
  async batch(statements){
   return transaction(async client=>{
    const results=[];
    for(const statement of statements){
     const r=await client.query(statement.text,statement.args);
     results.push({meta:{changes:r.rowCount}});
    }
    return results;
   });
  },
  async insertRecord(table,data,actor){
   if(!['products','areas','apps','prunings'].includes(table))throw new Error('Cadastro inválido.');
   return transaction(async client=>{
    // Serialize allocation so failed or concurrent inserts do not skip codes.
    await client.query('LOCK TABLE '+table+' IN EXCLUSIVE MODE');
    await client.query('INSERT INTO '+table+'(id,data,actor) SELECT COALESCE(MAX(id),0)+1,$1,$2 FROM '+table,[data,actor]);
   });
  },
  async saveAreaWithPrunings({id,version,data,prunings,actor}){
   return transaction(async client=>{
    // Same lock order as the existing inserts; all four dates commit together.
    await client.query('LOCK TABLE areas IN EXCLUSIVE MODE');
    await client.query('LOCK TABLE prunings IN EXCLUSIVE MODE');
    const conflict=()=>{throw Object.assign(new Error('Registro atualizado em outra sessão. Reabra a área antes de editar.'),{status:409})};
    if(id){
     const updated=await client.query('UPDATE areas SET data=$1,actor=$2,version=version+1 WHERE id=$3 AND version=$4 RETURNING id',[JSON.stringify(data),actor,id,version]);
     if(!updated.rowCount)conflict();
    }else{
     const inserted=await client.query('INSERT INTO areas(id,data,actor) SELECT COALESCE(MAX(id),0)+1,$1,$2 FROM areas RETURNING id',[JSON.stringify(data),actor]);
     id=inserted.rows[0].id;
    }
    for(const poda of prunings){
     const result=await client.query('SELECT id,data,version FROM prunings WHERE data::jsonb->>0=$1 AND data::jsonb->>1=$2',[String(id),poda.cycle]);
     const old=result.rows[0];
     if((old?.version||0)!==poda.version)conflict();
     const value=JSON.stringify([String(id),poda.cycle,poda.date]);
     if(old){
      if(JSON.parse(old.data)[2]!==poda.date)await client.query('UPDATE prunings SET data=$1,actor=$2,version=version+1 WHERE id=$3',[value,actor,old.id]);
     }else if(poda.date){
      await client.query('INSERT INTO prunings(id,data,actor) SELECT COALESCE(MAX(id),0)+1,$1,$2 FROM prunings',[value,actor]);
     }
    }
   });
  },
  async initialize({adminUser,adminPassword}={}){
   return transaction(async client=>{
    // Multiple Railway replicas may start simultaneously.
    await client.query('SELECT pg_advisory_xact_lock(85412027)');
    await client.query(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
    await client.query(readFileSync(new URL('./operations-schema.sql',import.meta.url),'utf8'));
    await client.query(readFileSync(new URL('./stock-schema.sql',import.meta.url),'utf8'));
    await client.query(readFileSync(new URL('./family-schema.sql',import.meta.url),'utf8'));
    await client.query(readFileSync(new URL('./fiscal-schema.sql',import.meta.url),'utf8'));
    await client.query(readFileSync(new URL('./nfse-schema.sql',import.meta.url),'utf8'));
    await migrateFiscalReferences(client);
    await initializeProduction(client, process.env.UAL_PRODUCTION_CREW_SEED);
    const applied=await client.query('SELECT id FROM migrations WHERE id=1');
    if(!applied.rowCount){
     const seed=JSON.parse(readFileSync(new URL('../data/seed.json',import.meta.url),'utf8'));
     for(const table of ['products','areas']){
      for(const [i,data] of seed[table].entries()){
       await client.query('INSERT INTO '+table+'(id,data,actor) VALUES($1,$2,$3)',[i+1,JSON.stringify(data),'Importação inicial UAL']);
      }
     }
     await client.query('INSERT INTO migrations VALUES(1)');
    }
    const cyclesApplied=await client.query('SELECT id FROM migrations WHERE id=2');
    if(!cyclesApplied.rowCount){
     // Existing dates belong to the documented 2027.1 schedule, even in 2026.
     await client.query(`INSERT INTO prunings(id,data,actor)
      SELECT id,jsonb_build_array(id::text,'2027.1',data::jsonb->>4)::text,'Migração de ciclos'
      FROM areas WHERE COALESCE(data::jsonb->>4,'')<>''`);
     // Do not guess the cycle of existing applications.
     await client.query(`UPDATE apps SET data=(data::jsonb || '[""]'::jsonb)::text,
      actor='Migração de ciclos',version=version+1 WHERE jsonb_array_length(data::jsonb)=5`);
     await client.query('INSERT INTO migrations VALUES(2)');
    }
    const admins=await client.query('SELECT id FROM users LIMIT 1');
    if(!admins.rowCount){
     if(!adminUser?.trim())throw new Error('Defina ADMIN_USER e ADMIN_PASSWORD no primeiro deploy.');
     passwordCheck(adminPassword);
     const salt=crypto.randomUUID();
     const user=await client.query("INSERT INTO users(name,role,salt,hash) VALUES($1,'Administrador',$2,$3) RETURNING id",[adminUser.trim(),salt,await hash(adminPassword,salt)]);
     await client.query("INSERT INTO audit(actor,action,entity,record) VALUES($1,'Primeiro acesso','Usuários',$2)",[adminUser.trim(),user.rows[0].id]);
    }
    const profilesApplied=await client.query('SELECT id FROM migrations WHERE id=3');
    if(!profilesApplied.rowCount){
     for(const profile of defaultProfiles){
      const result=await client.query('INSERT INTO profiles(name,permissions,system_admin) VALUES($1,$2,$3) RETURNING id',[profile.name,JSON.stringify(profile.permissions),profile.system_admin]);
      await client.query('UPDATE users SET profile_id=$1 WHERE role=$2 AND profile_id IS NULL',[result.rows[0].id,profile.name]);
     }
     await client.query('INSERT INTO migrations VALUES(3)');
    }
    // Covers initial admin recreation on an otherwise empty user table.
    if(!(await client.query('SELECT id FROM migrations WHERE id=4')).rowCount){
     await client.query(`UPDATE company_settings SET recipients='["32565444000160"]'::jsonb WHERE recipients='[]'::jsonb`);
     await client.query('INSERT INTO migrations VALUES(4)');
    }
    await client.query('UPDATE users SET profile_id=p.id FROM profiles p WHERE users.profile_id IS NULL AND users.role=p.name');
    if(!(await client.query('SELECT id FROM migrations WHERE id=5')).rowCount){
     await initializeFamilies(client);
     await client.query('INSERT INTO migrations VALUES(5)');
    }
    await initializeFamilyNumbers(client);
    if(!(await client.query('SELECT id FROM migrations WHERE id=6')).rowCount){
     await seedReferenceMetric(client);
     await client.query('INSERT INTO migrations VALUES(6)');
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=7')).rowCount){
     await client.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_preferences_check`);
     await client.query(`ALTER TABLE users ADD CONSTRAINT users_preferences_check CHECK(jsonb_typeof(preferences)='object' AND preferences->>'language' IN ('pt-BR','en','es','it') AND preferences->>'theme' IN ('light','dark'))`);
     await client.query('INSERT INTO migrations VALUES(7)');
    }
    await client.query(readFileSync(new URL('./schedules-schema.sql',import.meta.url),'utf8'));
    if(!(await client.query('SELECT id FROM migrations WHERE id=8')).rowCount){
     await migrateSchedules(client);
     await client.query('INSERT INTO migrations VALUES(8)');
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=9')).rowCount){
     await client.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false');
     await client.query('INSERT INTO migrations VALUES(9)');
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=10')).rowCount){
     await activateReferenceMetric(client);
     await client.query('INSERT INTO migrations VALUES(10)');
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=11')).rowCount){
     await client.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name text');
     await client.query("UPDATE users SET display_name=name WHERE display_name IS NULL OR btrim(display_name)=''");
     await client.query('INSERT INTO migrations VALUES(11)');
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=12')).rowCount){
     await client.query("CREATE TABLE IF NOT EXISTS mechanical_details(app_id integer PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,settings jsonb NOT NULL,version integer NOT NULL DEFAULT 1,actor text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now())");
     await client.query('INSERT INTO migrations VALUES(12)');
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=13')).rowCount){
     // One-time account defaults. Later personal choices must survive restarts.
     await client.query(`ALTER TABLE users ALTER COLUMN preferences SET DEFAULT '{"language":"pt-BR","theme":"light","sidebarStyle":"classic"}'::jsonb`);
     const sergio=await client.query("SELECT id FROM users WHERE lower(btrim(display_name)) IN ('sergio batista','sérgio batista')");
     if(sergio.rows.length>1)throw new Error('Há mais de um Sergio Batista; identifique a conta antes de aplicar o visual padrão.');
     const brandUserId=sergio.rows[0]?.id??null;
     await client.query(`INSERT INTO audit(actor,action,entity,record,previous,current)
      SELECT 'Migração de visual padrão','Alteração de visual padrão','Usuários',id,
       jsonb_build_object('preferences',preferences)::text,
       jsonb_build_object('preferences',preferences || jsonb_build_object('sidebarStyle',CASE WHEN id=$1 THEN 'brand' ELSE 'classic' END))::text
      FROM users WHERE preferences->>'sidebarStyle' IS DISTINCT FROM CASE WHEN id=$1 THEN 'brand' ELSE 'classic' END`,[brandUserId]);
     await client.query("UPDATE users SET preferences=preferences || jsonb_build_object('sidebarStyle',CASE WHEN id=$1 THEN 'brand' ELSE 'classic' END)",[brandUserId]);
     await client.query('INSERT INTO migrations VALUES(13)');
     console.info('Visual padrão: anterior para a equipe; contas com verde:',sergio.rows.length);
    }
    if(!(await client.query('SELECT id FROM migrations WHERE id=14')).rowCount){
     await client.query(`INSERT INTO fiscal_parties(document,name,supplier,default_note_type) VALUES
       ('05145037000121','POSTO IRRIGANTE LTDA',true,'Abastecimento'),
       ('11977831000215','CENTRAL DE ADUBOS COMERCIO E REPRESENTACOES LTDA',true,'Adubo')
       ON CONFLICT(document) DO UPDATE SET supplier=true,default_note_type=EXCLUDED.default_note_type,version=fiscal_parties.version+1
       WHERE fiscal_parties.default_note_type IS NULL`);
     await client.query('INSERT INTO migrations VALUES(14)');
    }
    await client.query(readFileSync(new URL('./mechanical-planning-schema.sql',import.meta.url),'utf8'));
    await client.query('DELETE FROM sessions WHERE expires<$1',[Date.now()]);
   });
  }
 };
}

