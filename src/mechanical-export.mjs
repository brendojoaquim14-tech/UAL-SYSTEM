import ExcelJS from 'exceljs';
import {mechanicalCalendar} from './field-calculations.mjs';

const prettyDate=value=>value?value.slice(0,10).split('-').reverse().join('/'):'';
const number=value=>value==null?'A conferir':Number(value).toLocaleString('pt-BR',{maximumFractionDigits:6});
const shift=(date,offset)=>new Date(Date.parse(date+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
const dark='08683C',light='DDEEDC',ink='183E28';
export async function mechanicalWorkbook(data,{status='all',forms=data.forms,today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date())}={}){
 const days=Array.from({length:7},(_,i)=>shift(data.from,i)),rows=data.rows.filter(r=>forms.includes(r.entry.form||'')&&(status==='all'||(r.realization==='Realizado')===(status==='done')));
 const model=mechanicalCalendar(rows,days,data.capacity,today),book=new ExcelJS.Workbook();book.creator='UAL GRAPES';
 const sheet=book.addWorksheet('Pulverização semanal',{views:[{state:'frozen',xSplit:8,ySplit:5,showGridLines:false}],pageSetup:{paperSize:8,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,showGridLines:false,margins:{left:.2,right:.2,top:.3,bottom:.3,header:.1,footer:.1}}});
 sheet.columns=[22,10,11,18,14,23,15,9,...Array(7).fill(30),28,30].map(width=>({width}));
 sheet.mergeCells('A1:Q1');sheet.getCell('A1').value='UAL GRAPES — CONTROLE SEMANAL DE PULVERIZAÇÃO';sheet.getRow(1).height=30;
 sheet.mergeCells('A2:Q2');sheet.getCell('A2').value=prettyDate(data.from)+' a '+prettyDate(days[6])+' · Capacidade: '+number(data.capacity)+' ha/trator/dia';sheet.getRow(2).height=25;
 sheet.addRow(['DIAS',...Array(7).fill(''),...days.map(prettyDate),'','']);sheet.mergeCells('A3:H3');
 sheet.addRow(['Nº DE APLICAÇÕES DIA',...Array(7).fill(''),...model.daily.map(d=>d.applications),'','']);sheet.mergeCells('A4:H4');
 sheet.addRow(['SETOR (SAFRA)','ÁREA (ha)','VÁLVULA','MÉTODO DE APLICAÇÃO','P.O','VARIEDADE','DATA DE PODA','DDP','SEGUNDA-FEIRA','TERÇA-FEIRA','QUARTA-FEIRA','QUINTA-FEIRA','SEXTA-FEIRA','SÁBADO','DOMINGO','MONITORIA','OBSERVAÇÕES']);
 for(const sector of model.sectors){
  const note=data.notes.find(n=>n.area_id===sector.areaId&&n.cycle===sector.cycle)||{},products=days.map(day=>sector.days[day].map(r=>(r.entry.productName||r.entry.sourceProduct||'')+' '+number(r.entry.dose)+' '+(r.entry.unit||'')+'/ha').join('\n'));
  const values=['LATADA '+(sector.areaData[0]||sector.areaId)+' ('+sector.cycle+')',sector.areaData[2]??'',sector.areaData[1]||'','TRATORIZADO',note.rootstock||'—',sector.areaData[3]||'',prettyDate(sector.pruningDate),sector.ddp??'',...products,note.monitoring||'',note.notes||''],row=sheet.addRow(values);
  const lines=values.map((v,i)=>String(v).split('\n').reduce((sum,line)=>sum+Math.max(1,Math.ceil(line.length/(sheet.columns[i].width-3))),0));row.height=Math.min(409,Math.max(65,Math.max(...lines)*13+12));
  row.getCell(2).numFmt='0.00####';for(let day=0;day<7;day++)if(products[day])row.getCell(day+9).fill={type:'pattern',pattern:'solid',fgColor:{argb:light}};
 }
 const summaries=[['HECTARES DO DIA',d=>d.missing?'A conferir':d.hectares],['TRATORES NECESSÁRIOS',d=>d.required??'A conferir'],['EQUIVALENTES (área / capacidade)',d=>d.equivalent??'A conferir']];
 for(const [label,value]of summaries){const row=sheet.addRow([label,...Array(7).fill(''),...model.daily.map(value),'','']);sheet.mergeCells(row.number,1,row.number,8);row.height=24;row.eachCell({includeEmpty:true},cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:light}};cell.font={name:'Calibri',size:11,bold:true,color:{argb:ink}};cell.numFmt=label==='TRATORES NECESSÁRIOS'?'0':'0.00####';});}
 const footer=sheet.addRow(['Uma aplicação por parcela/dia. Sucess e Ceratrap não entram na necessidade de tratores. A quantidade inteira é arredondada para cima. DDP: dias desde a poda até hoje.']);sheet.mergeCells(footer.number,1,footer.number,17);footer.height=32;
 sheet.eachRow((row,index)=>{row.eachCell({includeEmpty:true},cell=>{cell.font={name:'Calibri',size:10,color:{argb:ink},...cell.font};cell.alignment={vertical:'middle',horizontal:index>5&&cell.col>=9&&cell.col<=17?'left':'center',wrapText:true};if(index<=5){cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:index===1||index===5?dark:light}};cell.font={name:'Calibri',size:index===1?15:10,bold:true,color:{argb:index===1||index===5?'FFFFFF':ink}};}});});
 sheet.getRow(3).height=24;sheet.getRow(4).height=24;sheet.getRow(5).height=35;
 sheet.pageSetup.printTitlesRow='3:5';sheet.pageSetup.printArea='A1:Q'+sheet.rowCount;sheet.headerFooter.oddFooter='&LUAL GRAPES&RPágina &P de &N';
 return book.xlsx.writeBuffer();
}
