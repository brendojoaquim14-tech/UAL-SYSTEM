import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateDose,calculateProduct,normalizeMetricDose} from '../src/dose-calculations.mjs';
import {matchMetricProduct} from '../src/metrics.mjs';

test('123 supplied spreadsheet values: final dose; 102 comparable costs',()=>{
 const rows=JSON.parse(readFileSync(new URL('./fixtures/fito-week40.json',import.meta.url)));
 const products=JSON.parse(readFileSync(new URL('../data/seed.json',import.meta.url))).products.map((data,i)=>({id:i+1,data}));
 let compared=0,missing=0;
 for(const row of rows){
  const p=products.find(p=>p.id===matchMetricProduct(row,products));
  const c=calculateDose({...row,unitPrice:p?.data[12]});
  assert.equal(c.dose,Number(row.sourceDose),row.sourceProduct+' '+row.parcel+' DAP '+row.dap);
  const source=row.sourceCost.replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.');
  if(source&&c.costHa!==null){compared++;assert.equal(Math.round(c.costHa*100)/100,Number(source),row.sourceProduct+' cost');}else missing++;
 }
 assert.equal(rows.length,123);assert.equal(compared,102);assert.equal(missing,21);
});
test('dose bases, unit conversion and area preserve precision',()=>{
 const row={doseHa:'0',dose100:'350',volume:'750',unit:'ml',unitPrice:'65,79'};
 assert.deepEqual(calculateDose(row,'0.98'),{dose:2625,quantity:2572.5,stockQuantity:2.5725,stockUnit:'L',costHa:172.69875,costTotal:169.244775,basis:'100L',conflictingBases:false});
 assert.equal(calculateDose({...row,doseHa:'3500'}).dose,6125);
 assert.equal(calculateDose({...row,dose100:'30'}).dose,225);
 assert.equal(calculateDose({...row,volume:'500'}).dose,1750);
 assert.equal(calculateDose({...row,volume:''}).dose,null);
 assert.equal(calculateDose({...row,volume:'0'}).dose,null);
 assert.equal(calculateDose({...row,unitPrice:''}).costHa,null);
 assert.equal(calculateDose({...row,unitPrice:'0'}).costHa,0);
 assert.equal(calculateDose({doseHa:'25',unit:'Kg',unitPrice:'4.2'}).costHa,105);
 assert.equal(calculateDose({doseHa:'25',unit:'g',unitPrice:'4.2'}).costHa,0.105);
 assert.equal(calculateDose({...row,unit:'CX'}).stockQuantity,null);
 assert.equal(normalizeMetricDose({dose:'250'}).dose,'250');
 assert.equal(normalizeMetricDose({dose:'250',doseHa:'',dose100:'',volume:''}).dose,'');
});
test('catalogue computed fields follow the base and ignore stale derived values',()=>{
 const p=Array(19).fill('');Object.assign(p,{3:0,4:350,5:'ml',7:750,12:65.79,13:1750,14:1});
 const c=calculateProduct(p);assert.equal(c[13],2625);assert.equal(c[14],172.69875);assert.equal(p[13],1750);
 const seed=JSON.parse(readFileSync(new URL('../data/seed.json',import.meta.url))).products;
 let matched=0,pending=0,missingOriginal=0;
 for(const data of seed){const calc=calculateProduct(data);if(calc[13]===''){pending++;continue;}if(data[13]===null||data[13]===''){missingOriginal++;continue;}assert.ok(Math.abs(calc[13]-Number(data[13]))<0.000001,data[0]);matched++;}
 assert.equal(matched,483);assert.equal(pending,20);assert.equal(missingOriginal,13);
});

