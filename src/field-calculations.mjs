// Confirmed against NATAN JUNTO ENTENDIMENTO.xlsx, OPD M:N and NECCOMPRXESTOQUE G:I.
import {number,round,baseUnit} from './dose-calculations.mjs';
export function isMechanicalForm(value){
 const form=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
 // The application method is defined by Forma, never by product or situation.
 if(/FERTIRRIG|GARRAFA/.test(form)||/\bPET\b/.test(form))return false;
 return /MAOZINHA|\bETHREL\b|\bETHERL\b|PRO\s*GIBB|\bEXTRAS?\b/.test(form);
}
export function excelWeek(date){
 const d=new Date(date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!Number.isFinite(+d))return '';
 const year=d.getUTCFullYear(),start=new Date(Date.UTC(year,0,1));
 return (Math.floor(((d-start)/86400000+start.getUTCDay())/7)+1)+'/'+year;
}
export function mechanicalQuantity(entry,settings={}){
 const dose=number(entry.dose),area=number(entry.areaHa),volume=number(entry.volume),operations=number(settings.operations)||1,bicos=number(settings.nozzles);
 const form=String(entry.form||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase(),name=String(entry.productName||entry.sourceProduct||'').toUpperCase();
 const mao=form.includes('MAOZINHA'),gibb=name.includes('GIBB'),herbicide=form.includes('HERBICIDA');
 const error=!(dose>0)||!(area>0)?'Confira dose e área':mao&&!gibb&&!herbicide&&bicos===null?'Informe o número de bicos':null;
 const factor=herbicide||mao&&gibb||bicos===null?1:bicos/20;
 const quantity=error?null:round(dose*area/operations*factor),water=volume>0&&area>0?round(volume*area/operations):null,unit=baseUnit(entry.unit);
 return {quantity,unit:entry.unit||'',water,operations,nozzleFactor:factor,plannedQuantity:dose!==null&&area>0?round(dose*area):null,stockQuantity:quantity!==null&&unit?round(quantity*unit.factor):null,stockUnit:unit?.unit||'',error};
}
export function purchaseSummary(requirements,products,selectedWeeks){
 const selected=new Set(selectedWeeks),byId=new Map(products.map(p=>[p.id,p])),groups=new Map();
 for(const r of requirements){if(!selected.has(r.week))continue;
  let g=groups.get(r.productId);if(!g){const p=byId.get(r.productId);g={productId:r.productId,code:p.code,product:p.data[0],unit:p.planningUnit,balance:p.unit_conflicts||!p.unit?null:Number(p.balance),counted:!!p.counted_at,need:0,periods:new Set(),matrices:new Set(),weeks:new Set(),incomplete:false};groups.set(r.productId,g);}
  if(r.quantity===null)g.incomplete=true;else g.need+=r.quantity;
  g.periods.add(r.cycle);g.matrices.add(r.parcel+' ('+r.cycle+')');g.weeks.add(r.week);
 }
 return [...groups.values()].map(g=>({...g,need:round(g.need),projected:g.balance===null||g.incomplete?null:round(g.balance-g.need),buy:g.balance===null||g.incomplete?null:round(Math.max(0,g.need-g.balance)),status:g.balance===null||g.incomplete?'Conferir dados':g.need>g.balance?'Insuficiente':'OK',periods:[...g.periods].sort(),matrices:[...g.matrices].sort(),weeks:[...g.weeks]})).sort((a,b)=>a.product.localeCompare(b.product,'pt-BR'));
}

// VISUALIZ.LATADA TRATOR: one area per occupied sector/day, not one per product.
// H30 = 8 ha/day; J30:P30 exclude Sucess and Ceratrap before summing hectares.
export function mechanicalCalendar(rows,days,capacity=8,today=days[0]){
 const groups=new Map(),seen=new Set(),normalized=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
 for(const r of rows){if(r.realization==='Não realizado'||seen.has(r.id)||!days.includes(r.entry.date))continue;seen.add(r.id);const key=[r.areaId,r.cycle,r.pruningDate||''].join('|');if(!groups.has(key))groups.set(key,{key,areaId:r.areaId,cycle:r.cycle,pruningDate:r.pruningDate,areaData:r.areaData||[],days:Object.fromEntries(days.map(d=>[d,[]]))});groups.get(key).days[r.entry.date].push(r);}
 const sectors=[...groups.values()].sort((a,b)=>String(a.areaData[0]).localeCompare(String(b.areaData[0]),'pt-BR',{numeric:true})||String(a.areaData[1]).localeCompare(String(b.areaData[1]),'pt-BR')||a.cycle.localeCompare(b.cycle));
 for(const s of sectors){s.ddp=s.pruningDate&&today?Math.floor((Date.parse(today+'T00:00:00Z')-Date.parse(s.pruningDate+'T00:00:00Z'))/86400000):null;}
 const production=number(capacity),daily=days.map(date=>{let applications=0,hectares=0,missing=0;const tractors=new Set();
  for(const sector of sectors){const entries=sector.days[date];if(!entries.length)continue;applications++;
   const eligible=entries.filter(r=>!/(SUCESS|CERATRAP)/.test(normalized(r.entry.productName||r.entry.sourceProduct)));if(!eligible.length)continue;
   const areas=[...new Set(eligible.map(r=>number(r.entry.areaHa??r.areaData?.[2])))];if(areas.length!==1||!(areas[0]>0)){missing++;continue;}hectares+=areas[0];
   for(const r of eligible){const name=normalized(r.settings?.tractor);if(name)tractors.add(name);}
  }
  hectares=round(hectares);const ratio=production>0&&!missing?hectares/production:null,equivalent=ratio===null?null:round(ratio);
  return {date,applications,hectares,missing,equivalent,required:ratio===null?null:Math.max(0,Math.ceil(ratio-1e-12)),assigned:tractors.size};
 });return {sectors,daily,capacity:production};
}
