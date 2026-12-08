import test from 'node:test';
import assert from 'node:assert/strict';
import {cataloguePrice} from '../src/dose-calculations.mjs';
import {setup} from './profiles-fixture.mjs';
test('catalogue prices use numeric fields or retained source evidence, never invent missing prices',()=>{
 const d=Array(19).fill('');d[12]=null;d[18]='Preço de origem (R$/unid.): 178.82';assert.equal(cataloguePrice(d),'178.82');d[12]='';assert.equal(cataloguePrice(d),'');d[12]=0;assert.equal(cataloguePrice(d),'0');d[12]=null;d[18]='Sem preço de origem';assert.equal(cataloguePrice(d),'');
});
test('new schedules copy an absent price from the catalogue and keep existing snapshots fixed',async()=>{
 const f=await setup(),ok=async(p,b)=>{const r=await f.request(p,{cookie:f.cookies.admin,body:b});assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{const d=Array(19).fill('');d[0]='Produto';d[5]='ml';d[12]=47;await f.query('UPDATE products SET data=$1 WHERE id=1',[JSON.stringify(d)]);
 const m=await ok('metrics',{name:'Preço herdado',active:true,reference:'poda',source:'Teste',parcel:'L1-A',entries:[{id:'x',dap:0,productId:1,unit:'ml',doseHa:'0',dose100:'30',volume:'750'}]});
 const s=await ok('schedules',{metricId:m.id,version:1,areaId:1,cycle:'2027.1'}),first=await ok('schedule?id='+s.id);assert.equal(first.apps[0].schedule.unitPrice,'47');assert.equal(first.apps[0].schedule.costHa,10.575);assert.equal(first.snapshot.metricEntries[0].unitPrice,undefined);
 d[12]=99;await f.query('UPDATE products SET data=$1 WHERE id=1',[JSON.stringify(d)]);assert.deepEqual((await ok('schedule?id='+s.id)).snapshot,first.snapshot);assert.equal((await ok('schedule?id='+s.id)).apps[0].schedule.unitPrice,'47');
 }finally{await f.pg.close()}
});
