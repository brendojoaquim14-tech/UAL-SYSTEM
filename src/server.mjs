import {startFiscalSyncWorker} from './fiscal-sync.mjs';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import worker from './api.mjs';
import {createDatabase} from './database.mjs';

if(!process.env.DATABASE_URL)throw new Error('Defina DATABASE_URL.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10,connectionTimeoutMillis:10000});
pool.on('error',()=>console.error('Conexão com PostgreSQL interrompida.'));
const DB=createDatabase(pool);
await DB.initialize({adminUser:process.env.ADMIN_USER,adminPassword:process.env.ADMIN_PASSWORD});
const stopFiscalWorker=startFiscalSyncWorker(DB);
const production=process.env.NODE_ENV==='production';
const logo=readFileSync(new URL('../public/logo.jpg',import.meta.url));
const sidebarBrand=readFileSync(new URL('../public/ual-sidebar-brand.png',import.meta.url));
const server=http.createServer(async(req,res)=>{
 try{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','same-origin');
  if(req.url==='/health'){
   await pool.query('SELECT 1');
   res.writeHead(200,{'Content-Type':'application/json'});
   res.end('{"status":"ok"}');return;
  }
  if(req.url==='/logo.jpg'){
   res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=86400'});
   res.end(logo);return;
  }
  if(req.url==='/ual-sidebar-brand.png'){
   res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'});
   res.end(sidebarBrand);return;
  }
  const chunks=[];let size=0;
  for await(const chunk of req){
   size+=chunk.length;
   if(size>8000000){res.writeHead(413,{'Content-Type':'application/json'});res.end('{"error":"Arquivo acima do limite permitido."}');return}
   chunks.push(chunk);
  }
  const origin=process.env.PUBLIC_URL||(production?'https://':'http://')+req.headers.host;
  const request=new Request(new URL(req.url,origin),{
   method:req.method,headers:req.headers,
   body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)
  });
  const response=await worker.fetch(request,{DB});
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
 }catch{
  res.writeHead(500,{'Content-Type':'application/json'});
  res.end('{"error":"Falha ao processar a operação."}');
 }
});
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Portal UAL iniciado.'));
function shutdown(){server.close(async()=>{await stopFiscalWorker();await pool.end();process.exit(0)})}
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);


