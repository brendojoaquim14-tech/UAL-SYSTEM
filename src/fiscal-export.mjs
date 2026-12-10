import ExcelJS from 'exceljs';

export async function fiscalWorkbook(rows,{direction,from,to}){
 const book=new ExcelJS.Workbook(),label=direction==='emitida'?'Emitidas':'Recebidas';book.creator='UAL';
 const sheet=book.addWorksheet(label,{views:[{state:'frozen',ySplit:3,showGridLines:false}],pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,showGridLines:false,printTitlesRow:'1:3'}});
 sheet.columns=[14,13,10,48,23,19,25,48].map(width=>({width}));
 sheet.mergeCells('A1:H1');sheet.getCell('A1').value='UAL · Notas '+label.toLowerCase();sheet.getRow(1).height=29;
 sheet.mergeCells('A2:H2');sheet.getCell('A2').value=(from==='0001-01-01'?'Sem início definido':from.split('-').reverse().join('/'))+' a '+(to==='9999-12-31'?'sem fim definido':to.split('-').reverse().join('/'))+(direction==='recebida'?' · Quitadas em Contas a pagar ocultas':'');sheet.getRow(2).height=24;
 sheet.getRow(3).values=['Emissão','Número','Série','Empresa','CPF/CNPJ','Valor (R$)','Disponibilidade','Chave de acesso'];sheet.getRow(3).height=24;
 for(const item of rows){
  const date=/^\d{4}-\d{2}-\d{2}$/.test(item.issued||'')?new Date(item.issued+'T00:00:00Z'):item.issued||'';
  const row=sheet.addRow([date,String(item.number||''),String(item.series||''),item.party||'',item.party_document||'',Number(item.total_cents||0)/100,(item.cancelled?'Cancelada · ':'')+(item.purpose==='4'?'Devolução · ':'')+(item.complete?'XML disponível':'Resumo'),item.access_key]);
  row.height=32;row.getCell(1).numFmt='dd/mm/yyyy';row.getCell(6).numFmt='"R$" #,##0.00';
  row.eachCell(cell=>{cell.font={name:'Arial',size:10,color:{argb:'FF24382D'}};cell.alignment={vertical:'middle',wrapText:true};if(row.number%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF0F6F2'}};});
 }
 const total=sheet.addRow(['','','','','Total',rows.reduce((sum,r)=>sum+Number(r.total_cents||0),0)/100]);total.height=24;total.getCell(6).numFmt='"R$" #,##0.00';
 for(const number of [1,3,total.number])sheet.getRow(number).eachCell({includeEmpty:true},cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:number===1||number===3?'FF08683C':'FFDCEBDD'}};cell.font={name:'Arial',size:number===1?13:10,bold:true,color:{argb:number===1||number===3?'FFFFFFFF':'FF183E28'}};cell.alignment={vertical:'middle',wrapText:true};});
 sheet.getCell('A2').font={name:'Arial',size:10,color:{argb:'FF52675E'}};sheet.autoFilter={from:'A3',to:'H'+Math.max(3,rows.length+3)};
 return book.xlsx.writeBuffer();
}
