// Shared by the browser and the server. Quantities retain six decimals;
// currency is rounded only for presentation, never before multiplying by area.
export function number(value){
 if(value===null||value===undefined||String(value).trim()==='')return null;
 const text=String(value).trim().replace(',','.');
 if(!/^\d+(?:\.\d+)?$/.test(text))return null;
 const result=Number(text);return Number.isFinite(result)?result:null;
}
export const round=value=>Number.isFinite(value)?Math.round((value+Number.EPSILON)*1e6)/1e6:null;
export const numericText=value=>value===null?'':String(value);
export function cataloguePrice(data=[]){
 const direct=number(data[12]);if(direct!==null)return String(direct);
 // Initial import retained some numeric source prices in notes. Explicitly
 // cleared prices remain blank; only absent legacy values use that evidence.
 if(data[12]!==null&&data[12]!==undefined)return '';
 const legacy=String(data[18]||'').match(/Preço de origem \(R\$\/unid\.\):\s*([\d.,]+)/i)?.[1],value=number(legacy);
 return value===null?'':String(value);
}
export function baseUnit(unit){
 const key=String(unit||'').trim().toLowerCase();
 if(['ml','l','lt','litro','litros'].includes(key))return {unit:'L',factor:key==='ml'?0.001:1};
 if(['g','gr','kg','quilo','quilos'].includes(key))return {unit:'kg',factor:['g','gr'].includes(key)?0.001:1};
 if(['un','und','unid','unidade','unidades'].includes(key))return {unit:'un',factor:1};
 return null;
}
export function calculateDose(row,area=1){
 const ha=number(row.doseHa),per100=number(row.dose100),volume=number(row.volume),price=number(row.unitPrice),size=number(area),unit=baseUnit(row.unit);
 // Excel matrix P = Dose/ha + (Calda / 100 * Dose/100L).
 const raw=ha>0||per100>0&&volume>0?(ha||0)+(per100||0)*(volume||0)/100:null;
 const dose=round(raw),quantity=raw!==null&&size>0?round(raw*size):null;
 const costHa=raw!==null&&price!==null&&unit?round(raw*unit.factor*price):null;
 return {dose,quantity,stockQuantity:quantity!==null&&unit?round(raw*size*unit.factor):null,stockUnit:unit?.unit||'',costHa,costTotal:costHa!==null&&size>0?round(raw*unit.factor*price*size):null,basis:ha>0?'ha':per100>0?'100L':'',conflictingBases:ha>0&&per100>0};
}
export function normalizeMetricDose(row){
 const result={...row};
 // Older manual metrics only stored the final per-hectare dose. Interpret that
 // explicit legacy value as /ha. Never fall back after a user clears the bases.
 if(!Object.hasOwn(row,'doseHa')&&!Object.hasOwn(row,'dose100'))result.doseHa=String(row.dose??'');
 result.dose=numericText(calculateDose(result).dose);
 return result;
}
export function calculateProduct(data){
 const result=[...data],c=calculateDose({doseHa:data[3],dose100:data[4],unit:data[5],volume:data[7],unitPrice:data[12]});
 result[13]=c.dose??'';result[14]=c.costHa??'';return result;
}

