import {normalizeMetricDose} from './dose-calculations.mjs';
import ExcelJS from 'exceljs';
import {deny} from './access.mjs';
export const fold=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
export const originCode=p=>String(p.data[18]||'').match(/Código de origem:\s*([^\s·]+)/i)?.[1]||'';
export function matchMetricProduct(row,products){
 const matches=products.filter(p=>fold(p.data[0])===fold(row.sourceProduct));
 const num=x=>x===''||x==null?null:Number(String(x).replace(',','.'));
 const doses=matches.filter(p=>(num(row.doseHa)==null||num(row.doseHa)===0||num(p.data[3])===num(row.doseHa))&&(num(row.dose100)==null||num(row.dose100)===0||num(p.data[4])===num(row.dose100))&&(!row.unit||fold(row.unit)===fold(p.data[5])));
 const coded=doses.filter(p=>row.sourceCode&&originCode(p)===row.sourceCode);
 return coded.length===1?coded[0].id:doses.length===1?doses[0].id:null;
}
const aliases={sourceWeek:['sem','semana','semana n°'],sourceSap:['sap'],sourceDate:['data'],parcel:['parcela','parc'],dap:['dap','dt'],sourceProduct:['produtos','produto'],sourceCode:['codigo'],unit:['unid.','unid','unidade'],volume:['vol.(l/ha)','vol(l/ha)','vol.(l/ha)','calda (l/ha)'],doseHa:['dose/ha','dose / ha'],dose100:['dose/100','dose/100l'],dose:['dose','dose/l','dose/','dose total'],sourceCost:['r$/ha','rs/ha'],form:['forma'],situation:['situacao'],notes:['observacao','observacoes']};
function value(cell){const v=cell.value;if(v&&typeof v==='object'){if(v instanceof Date)return v.toISOString().slice(0,10);if(v.error)return '#N/D';if(v.formula||v.sharedFormula)return v.result?.error?'#N/D':v.result??'';if(v.richText)return v.richText.map(x=>x.text).join('');return cell.text||'';}return v??'';}
function safeZip(bytes){
 let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){end=i;break}
 if(end<0)deny('Selecione uma planilha XLSX válida.');
 const count=bytes.readUInt16LE(end+10);let offset=bytes.readUInt32LE(end+16),size=0;
 if(count>1000||count===0)deny('Planilha acima do limite de arquivos internos.');
 for(let i=0;i<count;i++){
  if(offset+46>bytes.length||bytes.readUInt32LE(offset)!==0x02014b50)deny('Planilha XLSX inválida.');
  size+=bytes.readUInt32LE(offset+24);if(size>40000000)deny('Planilha muito grande após descompactar (limite 40 MB).');
  offset+=46+bytes.readUInt16LE(offset+28)+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32);
 }
}
export async function readMetricWorkbook(base64,products){
 if(typeof base64!=='string'||base64.length>7000000)deny('Selecione uma planilha XLSX de até 5 MB.');
 const bytes=Buffer.from(base64,'base64');if(bytes.length>5000000||bytes.length<22)deny('Selecione uma planilha XLSX de até 5 MB.');safeZip(bytes);
 const workbook=new ExcelJS.Workbook();try{await workbook.xlsx.load(bytes)}catch{deny('Não foi possível ler a planilha. Salve uma cópia em XLSX pelo Excel.')}
 const candidates=[];let scanned=0;
 for(const sheet of workbook.worksheets){
  if(sheet.rowCount>30000||sheet.columnCount>1000)deny('Planilha excede os limites de linhas ou colunas.');
  let header;
  for(let n=1;n<=Math.min(sheet.rowCount,30);n++){
   const map={};sheet.getRow(n).eachCell((cell,col)=>{const h=fold(value(cell)).replace(/\s/g,'');if(h==='dose/ha'&&map.doseHa&&map.form&&col>map.form){map.dose=col;return;}for(const [key,names]of Object.entries(aliases))if(names.some(s=>s.replace(/\s/g,'')===h)&&!map[key])map[key]=col;});
   if(map.parcel&&map.dap&&map.sourceProduct){header={n,map};break}
  }
  if(!header)continue;
  const parcels=new Map();
  for(let n=header.n+1;n<=sheet.rowCount;n++){
   if(++scanned>60000)deny('Planilha excede o limite de leitura.');
   const row=sheet.getRow(n),data=Object.fromEntries(Object.entries(header.map).map(([k,col])=>[k,String(value(row.getCell(col))).trim()]));
   if(!data.parcel)continue;
   if(!parcels.has(data.parcel))parcels.set(data.parcel,{sheet:sheet.name,parcel:data.parcel,entries:[],excluded:0});
   const candidate=parcels.get(data.parcel);
   if(!data.sourceProduct||Object.values(data).some(v=>/#(?:N\/D|N\/A|REF!|VALUE!|DIV\/0!|VALOR!)/i.test(v))||data.dap===''||!Number.isInteger(Number(data.dap))){candidate.excluded++;continue}
   candidate.entries.push({...data,sourceDose:data.dose||'',id:crypto.randomUUID(),sourceRow:n,dap:Number(data.dap),productId:matchMetricProduct(data,products)});
  }
  candidates.push(...parcels.values());
 }
 candidates.sort((a,b)=>b.entries.length-a.entries.length||a.sheet.localeCompare(b.sheet)||a.parcel.localeCompare(b.parcel));
 if(!candidates[0]?.entries.length)deny('Não encontrei linhas válidas com Parcela, DAP (ou DT) e Produto. Confira os cabeçalhos e salve os resultados das fórmulas no Excel.');
 if(candidates[0].entries.length>2000)deny('A parcela possui mais de 2.000 itens. Divida o cronograma.');
 return {...candidates[0],candidates:candidates.map(({sheet,parcel,entries,excluded})=>({sheet,parcel,count:entries.length,excluded}))};
}
export function validateMetric(b){
 if(typeof b.name!=='string'||!b.name.trim()||b.name.length>150)deny('Informe o nome da métrica.');
 if(b.reference!==null&&!['poda','colheita'].includes(b.reference))deny('Selecione a referência das datas.');
 if(typeof b.active!=='boolean'||!Array.isArray(b.entries)||!b.entries.length||b.entries.length>2000)deny('Informe de 1 a 2.000 itens.');
 const seen=new Set();for(const row of b.entries){
  if(!row||typeof row.id!=='string'||row.id.length>100||seen.has(row.id)||(row.dap===null?b.active:(!Number.isInteger(row.dap)||row.dap< -730||row.dap>1460)))deny('Revise os dias dos itens. Itens sem DAP só podem ser salvos com a métrica inativa.');seen.add(row.id);
  if(row.productId!==null&&(!Number.isSafeInteger(row.productId)||row.productId<1))deny('Selecione um produto válido.');
  for(const key of ['sourceWeek','sourceSap','sourceDate','sourceProduct','sourceCode','unit','volume','doseHa','dose100','dose','unitPrice','sourceDose','sourceCost','form','situation','notes']){if(row[key]!==undefined&&(typeof row[key]!=='string'||row[key].length>4000||/#(?:N\/D|N\/A)/i.test(row[key])))deny('Remova os itens #N/D e revise os campos da métrica.');}
  for(const key of ['volume','doseHa','dose100','dose','unitPrice'])if(row[key]!==undefined&&row[key]!==''&&(!/^\d+(?:[.,]\d+)?$/.test(row[key])||!Number.isFinite(Number(row[key].replace(',','.')))))deny('Revise os valores numéricos das doses e da calda.');
 }
 for(const key of ['source','parcel'])if(typeof b[key]!=='string'||b[key].length>300)deny('Origem da métrica inválida.');
 return {name:b.name.trim(),reference:b.reference,active:b.active,entries:b.entries.map(normalizeMetricDose),source:b.source,parcel:b.parcel};
}


