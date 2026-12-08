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
