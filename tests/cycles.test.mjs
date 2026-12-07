import {defaultProfiles} from '../src/access.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/api.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
async function post(path,data,{role='Operador',area=true,version=true,id}={}){
 const saved=[];
 const statement=(sql,args=[])=>({
 bind:(...values)=>statement(sql,values),
 async first(){
  if(sql.includes('JOIN sessions'))return {id:1,name:'Teste',role,active:true,permissions:defaultProfiles.find(p=>p.name===role).permissions,system_admin:role==='Administrador'};
  if(sql.includes('FROM areas'))return area?{id:1}:null;
  if(sql.includes('FROM products'))return {id:1};
  if(sql.includes('FROM prunings'))return {data:JSON.stringify(['1','2027.1','2026-11-30'])};
  return null;
 },
 async run(){return {meta:{changes:version?1:0}}},
 async all(){return {results:[]}}
 });
 const db={prepare:statement,insertRecord:async(...args)=>saved.push(args)};
 const response=await api.fetch(new Request('http://localhost/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({data,id,version:1})}),{DB:db});
 return {response,saved};
}
test('poda em 2026 pode pertencer a 2027.1; normaliza área',async()=>{
 const r=await post('prunings',['01','2027.1','2026-11-30']);assert.equal(r.response.status,200);assert.equal(JSON.parse(r.saved[0][1])[0],'1');
});
for(const [label,data,options,status] of [
 ['ciclo inválido',['1','2027.3','2027-01-01'],{},400],
 ['data inexistente',['1','2027.1','2027-02-30'],{},400],
 ['área inexistente',['1','2027.1','2027-01-01'],{area:false},400],
 ['perfil consulta',['1','2027.1','2027-01-01'],{role:'Consulta'},403],
 ['transferência de ciclo histórico',['1','2028.1','2027-01-01'],{id:1},400],
 ['edição concorrente',['1','2027.1','2027-01-01'],{id:1,version:false},409]
])test(label,async()=>assert.equal((await post('prunings',data,options)).response.status,status));
test('aplicação exige ciclo',async()=>assert.equal((await post('apps',['2027-01-01','1','1','Equipe','',''])).response.status,400));
test('aplicação vincula área e ciclo antes do cronograma',async()=>assert.equal((await post('apps',['2026-12-01','1','1','Equipe','','2027.1'])).response.status,200));
test('interface oferece ano de trabalho e seguinte; permite voltar ao histórico',()=>{
 const scripts=[...readFileSync(new URL('../public/index.html',import.meta.url),'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)];
 for(const script of scripts)new vm.Script(script[1]);
 const context=vm.createContext({document:{querySelector:()=>({}),addEventListener:()=>{}},localStorage:{getItem:()=>null}});
 vm.runInContext(scripts[1][1].replace('boot().catch(e=>root.textContent=e.message);',''),context);
 assert.equal(vm.runInContext("cycles().join(',')",context),'2027.1,2027.2,2028.1,2028.2');
 assert.equal(vm.runInContext("workYear=2026;cycles().join(',')",context),'2026.1,2026.2,2027.1,2027.2');
});
