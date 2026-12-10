import test from 'node:test';import assert from 'node:assert/strict';
import {mechanicalCalendar} from '../src/field-calculations.mjs';
import {setup} from './profiles-fixture.mjs';
const days=['2027-01-04','2027-01-05','2027-01-06','2027-01-07','2027-01-08','2027-01-09','2027-01-10'];
const row=(id,areaId,ha,name,date=days[0])=>({id,areaId,cycle:'2027.1',pruningDate:'2026-12-01',areaData:[String(areaId),'AB',ha,'Uva'],entry:{date,areaHa:ha,productName:name,dose:500,unit:'ml',form:'Mãozinha'},settings:{tractor:'T01'}});
test('weekly spreadsheet counts sector/day once, excludes bait-only areas and estimates tractors from hectares',()=>{
 const rows=[row(1,1,8,'Produto'),row(2,1,8,'Redusor'),row(3,2,2,'Outro'),row(4,3,4,'Sucess'),row(5,3,4,'Ceratrap'),row(6,1,8,'Produto',days[1])];
 const model=mechanicalCalendar([...rows,rows[0]],days,8,'2027-01-04');assert.equal(model.sectors.length,3);assert.equal(model.sectors[0].days[days[0]].length,2);assert.equal(model.daily[0].applications,3);assert.equal(model.daily[0].hectares,10);assert.equal(model.daily[0].equivalent,1.25);assert.equal(model.daily[0].required,2);assert.equal(model.daily[0].assigned,1);assert.equal(model.daily[1].required,1);assert.equal(model.daily[6].required,0);assert.equal(model.sectors[0].ddp,34);assert.equal(mechanicalCalendar(rows,days,5).daily[0].equivalent,2);
 const incomplete=mechanicalCalendar([row(7,1,null,'Produto')],days,8);assert.equal(incomplete.daily[0].required,null);assert.equal(incomplete.daily[0].missing,1);
 assert.equal(mechanicalCalendar([row(7,1,8,'Produto'),row(8,1,9,'Outro')],days,8).daily[0].required,null);
});
test('tractor capacity and weekly annotations persist with permission and concurrency checks',async()=>{
 const f=await setup(),call=(a,b,role='admin')=>f.request(a,{cookie:f.cookies[role],body:b}),json=async(a,b)=>{const r=await call(a,b);assert.equal(r.status,200,await r.clone().text());return r.json()};
 try{const metric=await json('metrics',{name:'Mecânica',reference:'poda',active:true,source:'Teste',parcel:'L1-A',entries:[{id:'t1',dap:35,productId:1,sourceProduct:'Produto',unit:'ml',form:'Mãozinha',dose:'500',doseHa:'500',volume:'500'}]});await json('metric-generate',{metricId:metric.id,version:1,areaId:1,cycle:'2027.1',responsible:'Admin'});
 const initial=await json('mechanical?from=2027-01-04&to=2027-01-10&cycle=2027.1');assert.equal(initial.capacity,8);assert.equal(initial.planningVersion,1);
 const updated=await json('mechanical-planning-settings',{capacity:6.5,version:1});assert.equal(updated.capacity,6.5);assert.equal((await call('mechanical-planning-settings',{capacity:7,version:1})).status,409);assert.equal((await call('mechanical-planning-settings',{capacity:0,version:2})).status,400);assert.equal((await call('mechanical-planning-settings',{capacity:7,version:2},'consulta')).status,403);
 const note={areaId:1,cycle:'2027.1',week:days[0],version:0,rootstock:'IAC 766',monitoring:'Monitorar área',notes:'Texto da semana'};await json('mechanical-week-notes',note);assert.equal((await call('mechanical-week-notes',note)).status,409);assert.equal((await call('mechanical-week-notes',{...note,week:days[1]})).status,400);
 await f.db.initialize();const after=await json('mechanical?from=2027-01-04&to=2027-01-10&cycle=2027.1');assert.equal(after.capacity,6.5);assert.equal(after.notes[0].rootstock,'IAC 766');assert.equal(after.notes[0].version,1);assert.equal((await json('mechanical?from=2027-01-11&to=2027-01-17&cycle=2027.1')).notes.length,0);
 }finally{await f.pg.close()}
});
