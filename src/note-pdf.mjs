import {spawn} from 'node:child_process';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';

function summaryPdf(r){
 const d=r.document,money=v=>(Number(v||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const lines=['UAL - Resumo da NF-e','Dados recebidos pelo portal',
 'NF-e: '+(d.number||'')+' / Serie: '+(d.series||''),'Emissao: '+(d.issued||''),
 'Emitente: '+(d.supplierName||''),'CPF/CNPJ: '+(d.supplierDocument||''),
 'Destinatario: '+(d.recipientName||d.recipient?.xNome||d.recipientDocument||''),
 'Chave: '+r.access_key,'Tipo: '+(d.noteType||'Não classificada'),
 'Situacao: '+(d.cancelled||d.sefazStatus==='2'?'CANCELADA':r.complete?'XML disponivel':'Somente resumo'),
 'Total: '+money(d.totalCents),''];
 lines.push('Aguardando XML completo para consultar os itens e gerar o DANFE.');
 for(const i of d.items||[])lines.push((i.code||'')+' - '+i.description,'Quantidade: '+i.quantity+' '+i.unit+' | Unitario: '+i.unitPrice+' | Total: '+money(i.totalCents),'');
 const wrapped=lines.flatMap(s=>String(s).match(/.{1,90}/gu)||['']),pages=[];for(let i=0;i<wrapped.length;i+=48)pages.push(wrapped.slice(i,i+48));
 const objects=['','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
 const quote=s=>s.replace(/[^\x20-\xff]/g,' ').replace(/([\\()])/g,'\\$1');
 const kids=[];for(const [n,rows] of pages.entries()){const id=objects.length+1,stream='BT /F1 11 Tf 40 800 Td 15 TL '+rows.map(s=>'('+quote(s)+') Tj T*').join('\n')+' (Pagina '+(n+1)+' de '+pages.length+') Tj ET';kids.push(id+' 0 R');objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+Buffer.byteLength(stream,'latin1')+' >>\nstream\n'+stream+'\nendstream');}
 objects[0]='<< /Type /Catalog /Pages 2 0 R >>';objects[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+pages.length+' >>';
 let output='%PDF-1.4\n',offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(output,'latin1'));output+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const start=Buffer.byteLength(output,'latin1');output+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';return new Uint8Array(Buffer.from(output,'latin1'));
}

export function fiscalPdfName(row){
 const number=String(row.document.number||'').replace(/\D/g,'');
 const key=String(row.access_key).replace(/\D/g,'');
 return (row.document.model==='NFSE'?'DANFSe':row.complete?'DANFE':'Resumo')+'-'+number+'-'+key+'.pdf';
}

function* inputRecords(rows){
 for(const row of rows){
  const record={name:fiscalPdfName(row)};
  if(row.pdf){record.summary=Buffer.from(row.pdf).toString('base64');}
  else if(row.complete){
   if(!row.xml?.length)throw Error('XML ausente ao gerar o DANFE.');
   record.xml=Buffer.from(row.xml).toString('utf8');
   record.cancelled=!!row.document.cancelled||row.document.sefazStatus==='2';
  }else record.summary=Buffer.from(summaryPdf(row)).toString('base64');
  yield JSON.stringify(record)+'\n';
 }
}

export async function renderFiscalFiles(rows,format){
 const script=fileURLToPath(new URL('./render-danfe.py',import.meta.url));
 const child=spawn(process.env.DANFE_PYTHON||(process.platform==='win32'?'python':'python3'),[script,format],{stdio:['pipe','pipe','pipe'],windowsHide:true});
 const finished=new Promise((resolve,reject)=>{
  child.once('error',reject);
  child.once('close',code=>code===0?resolve():reject(Error('Falha ao gerar o documento fiscal.')));
 });
 child.stderr.resume();
 const chunks=[];
 child.stdout.on('data',chunk=>chunks.push(chunk));
 try{
  await Promise.all([finished,pipeline(Readable.from(inputRecords(rows)),child.stdin)]);
  return Buffer.concat(chunks);
 }finally{if(child.exitCode===null&&!child.killed)child.kill();}
}

export function notePdf(row){
 return row.complete?renderFiscalFiles([row],'pdf'):summaryPdf(row);
}

