// Consulta interna em PDF; não representa DANFE nem substitui o XML autorizado.
export function notePdf(r){
 const d=r.document,money=v=>(Number(v||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const lines=['UAL - Consulta de nota','Documento de consulta interna - nao substitui o DANFE',
 'NF-e: '+(d.number||'')+' / Serie: '+(d.series||''),'Emissao: '+(d.issued||''),
 'Emitente: '+(d.supplierName||''),'CPF/CNPJ: '+(d.supplierDocument||''),
 'Destinatario: '+(d.recipientName||d.recipient?.xNome||d.recipientDocument||''),
 'Chave: '+r.access_key,'Tipo: '+(d.noteType||'Não classificada'),
 'Situacao: '+(d.cancelled||d.sefazStatus==='2'?'CANCELADA':r.complete?'XML disponivel':'Somente resumo'),
 'Total: '+money(d.totalCents),''];
 if(!r.complete)lines.push('XML completo indisponivel. O resumo nao contem os itens.');
 for(const i of d.items||[])lines.push((i.code||'')+' - '+i.description,'Quantidade: '+i.quantity+' '+i.unit+' | Unitario: '+i.unitPrice+' | Total: '+money(i.totalCents),'');
 const wrapped=lines.flatMap(s=>String(s).match(/.{1,90}/gu)||['']),pages=[];for(let i=0;i<wrapped.length;i+=48)pages.push(wrapped.slice(i,i+48));
 const objects=['','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
 const quote=s=>s.replace(/[^\x20-\xff]/g,' ').replace(/([\\()])/g,'\\$1');
 const kids=[];for(const [n,rows] of pages.entries()){const id=objects.length+1,stream='BT /F1 11 Tf 40 800 Td 15 TL '+rows.map(s=>'('+quote(s)+') Tj T*').join('\n')+' (Pagina '+(n+1)+' de '+pages.length+') Tj ET';kids.push(id+' 0 R');objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+Buffer.byteLength(stream,'latin1')+' >>\nstream\n'+stream+'\nendstream');}
 objects[0]='<< /Type /Catalog /Pages 2 0 R >>';objects[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+pages.length+' >>';
 let output='%PDF-1.4\n',offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(output,'latin1'));output+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const start=Buffer.byteLength(output,'latin1');output+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';return new Uint8Array(Buffer.from(output,'latin1'));
}
