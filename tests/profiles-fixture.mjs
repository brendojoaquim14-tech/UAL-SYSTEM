import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createDatabase} from '../src/database.mjs';
import api,{hash} from '../src/api.mjs';

export async function setup(){
 const pg=new PGlite();
 const query=async(sql,args)=>{
  if(!args && (sql.includes('CREATE TABLE') || sql.includes('CREATE OR REPLACE FUNCTION'))){const results=await pg.exec(sql);return {rows:[],rowCount:results.at(-1)?.affectedRows||0}}
  const r=await pg.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};
 };
 const db=createDatabase({query,connect:async()=>({query,release(){}})});
 await pg.exec(readFileSync(new URL('../src/schema.sql',import.meta.url),'utf8'));
 await query('INSERT INTO migrations VALUES(1)');
 const salt='test-salt',passwordHash=await hash('Teste-123!',salt);
 for(const [name,role] of [['admin','Administrador'],['operador','Operador'],['consulta','Consulta']]){
  await query('INSERT INTO users(name,role,salt,hash) VALUES($1,$2,$3,$4)',[name,role,salt,passwordHash]);
 }
 await query('INSERT INTO areas(id,data) VALUES(1,$1)',[JSON.stringify(['1','A',1,'Uva','2026-11-30'])]);
 await query('INSERT INTO products(id,data) VALUES(1,$1)',[JSON.stringify(['Produto',...Array(18).fill('')])]);
 await db.initialize();
 async function request(path,{cookie='',body}={}){
  return api.fetch(new Request('http://localhost/api/'+path,{method:body?'POST':'GET',headers:{cookie,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),{DB:db});
 }
 const cookies={};
 for(const name of ['admin','operador','consulta']){
  const response=await request('login',{body:{name,pass:'Teste-123!'}});
  if(response.status!==200)throw Error('Login de teste falhou: '+await response.text());
  cookies[name]=response.headers.get('set-cookie').split(';')[0];
 }
 return {pg,db,query,request,cookies,api};
}

