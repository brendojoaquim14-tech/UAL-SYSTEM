function fiscalCatalogAddress(r){return r.data?.enderDest||r.data?.enderEmit||{};}
import ExcelJS from 'exceljs';
const code=id=>String(id).padStart(4,'0');
export function fiscalDocument(v){const d=String(v||'').replace(/\D/g,'').slice(0,14);return d.length<=11?d.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/,'$1.$2.$3-$4'):d.replace(/^(\d{2})(\d)/,'$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/,'$1.$2.$3').replace(/(\d{3})(\d{4})(\d{0,2})$/,'$1/$2-$3');}
export function fiscalPartyCode(r){return [r.customer?'C'+String(r.id).padStart(4,'0'):'',r.supplier?'F'+String(r.id).padStart(4,'0'):''].filter(Boolean).join(' / ');}

export function catalogRows(rows,{type,q='',sort='code',family=''}){
 const product=type==='products',term=q.toLocaleLowerCase();
 return rows.filter(r=>[code(r.id),fiscalPartyCode(r),r.name,r.document,fiscalDocument(r.document),r.source_code,r.issuer,r.family,r.ncm,(r.default_note_type==='Adubo'?'Adubos':r.default_note_type)||''].join(' ').toLocaleLowerCase().includes(term)&&(!product||!family||r.family===family)).sort((a,b)=>{const match=/^(\d+):(asc|desc)$/.exec(sort);if(!match)return sort==='name'?a.name.localeCompare(b.name,'pt-BR',{numeric:true}):sort==='desc'?b.id-a.id:a.id-b.id;const index=Number(match[1]),value=r=>(product?[r.id,r.issuer+' / '+r.source_code,r.name,r.unit,r.ncm,r.kind,r.family,r.stock_balance??'']:[r.id,r.document,r.name,r.customer?'Sim':'Não',r.supplier?'Sim':'Não',(r.default_note_type==='Adubo'?'Adubos':r.default_note_type)||'',fiscalCatalogAddress(r).xMun,fiscalCatalogAddress(r).UF,fiscalCatalogAddress(r).xBairro])[index];return (match[2]==='desc'?-1:1)*String(value(a)??'').localeCompare(String(value(b)??''),'pt-BR',{numeric:true})||a.id-b.id}).map(r=>product?[code(r.id),fiscalDocument(r.issuer),String(r.source_code),r.name,r.unit,r.ncm,r.kind,r.family||'',r.stock_balance===null||r.stock_balance===undefined?'Não disponível':String(r.stock_balance),r.stock_unit||'']:[fiscalPartyCode(r),fiscalDocument(r.document),r.name,r.customer?'Sim':'Não',r.supplier?'Sim':'Não',(r.default_note_type==='Adubo'?'Adubos':r.default_note_type)||'',fiscalCatalogAddress(r).xMun||'',fiscalCatalogAddress(r).UF||'',fiscalCatalogAddress(r).xBairro||'']);
}
export async function catalogWorkbook(rows,options){
 const product=options.type==='products',book=new ExcelJS.Workbook();book.creator='UAL';
 const sheet=book.addWorksheet(product?'Produtos fiscais':'Clientes e fornecedores',{views:[{state:'frozen',ySplit:2,showGridLines:false}],pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,showGridLines:false,printTitlesRow:'1:2'}});
 const headers=product?['Código UAL','CPF/CNPJ origem','Código XML','Descrição','Unidade','NCM','Tipo','Família','Saldo registrado','Unidade estoque']:['Código','CPF/CNPJ','Nome','Cliente','Fornecedor','Tipo padrão de nota','Município','UF','Bairro'];
 sheet.columns=(product?[17,24,23,60,12,14,14,32,22,18]:[25,24,65,15,15,22,28,8,30]).map(width=>({width}));
 sheet.mergeCells(1,1,1,headers.length);sheet.getCell('A1').value='UAL — '+sheet.name;sheet.getRow(1).height=30;sheet.addRow(headers);
 for(const values of catalogRows(rows,options)){const row=sheet.addRow(values);row.height=30;row.eachCell(c=>{c.numFmt='@';c.font={name:'Arial',size:10};c.alignment={vertical:'middle',wrapText:true};if(row.number%2)c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF0F6F2'}};});}
 for(const n of [1,2])sheet.getRow(n).eachCell(c=>{c.font={name:'Arial',size:n===1?13:10,bold:true,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF08683C'}};c.alignment={vertical:'middle',wrapText:true};});
 sheet.autoFilter={from:{row:2,column:1},to:{row:Math.max(2,sheet.rowCount),column:headers.length}};return book.xlsx.writeBuffer();
}
