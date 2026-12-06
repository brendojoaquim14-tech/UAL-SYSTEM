import {readFileSync} from 'node:fs';
import {hash,passwordCheck} from './api.mjs';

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
  async initialize({adminUser,adminPassword}={}){
   return transaction(async client=>{
    // Multiple Railway replicas may start simultaneously.
    await client.query('SELECT pg_advisory_xact_lock(85412027)');
    await client.query(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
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
    await client.query('DELETE FROM sessions WHERE expires<$1',[Date.now()]);
   });
  }
 };
}
