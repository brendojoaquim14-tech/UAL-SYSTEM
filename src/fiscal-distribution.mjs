import https from 'node:https';
import {gunzipSync} from 'node:zlib';
import {xmlParser,asList,COMPANY} from './fiscal.mjs';
import {deny} from './access.mjs';
export function parseDistribution(xml){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))deny('Resposta inválida da SEFAZ.',502);
 const root=xmlParser.parse(xml);function find(o){if(!o||typeof o!=='object')return null;if(o.retDistDFeInt)return o.retDistDFeInt;for(const v of Object.values(o)){const f=find(v);if(f)return f}return null}const r=find(root);if(!r||!r.cStat)deny('Resposta da SEFAZ sem situação.',502);
 if(asList(r.loteDistDFeInt?.docZip).length>50)deny('Lote de distribuição acima do limite.',502);const docs=asList(r.loteDistDFeInt?.docZip).map(d=>{const nsu=d['@_NSU'],schema=d['@_schema'];if(!/^\d{15}$/.test(nsu||'')||typeof schema!=='string'||schema.length>150)deny('NSU inválido na resposta.',502);let content;try{content=gunzipSync(Buffer.from(d['#text'],'base64'),{maxOutputLength:2000000}).toString('utf8')}catch{deny('Documento compactado inválido.',502)}return {nsu,schema,xml:content};});
 if((r.ultNSU&&!/^\d{15}$/.test(r.ultNSU))||(r.maxNSU&&!/^\d{15}$/.test(r.maxNSU)))deny('Cursor inválido na resposta.',502);
 if(['137','138'].includes(r.cStat)&&(!r.ultNSU||!r.maxNSU||r.ultNSU>r.maxNSU))deny('Cursor ausente ou inconsistente.',502);return {status:r.cStat,message:r.xMotivo,nsu:r.ultNSU,maxNsu:r.maxNSU,documents:docs};
}
export async function fetchDistribution(pfx,password,nsu){
 if(!/^\d{15}$/.test(nsu))deny('NSU inválido.');
 const payload=`<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>26</cUFAutor><CNPJ>${COMPANY}</CNPJ><distNSU><ultNSU>${nsu}</ultNSU></distNSU></distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`;
 const connectionError=()=>Object.assign(new Error('Não foi possível consultar a SEFAZ. Tente após o intervalo indicado.'),{status:502});
 const response=await new Promise((resolve,reject)=>{const req=https.request('https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',{method:'POST',pfx,passphrase:password,rejectUnauthorized:true,timeout:45000,headers:{'Content-Type':'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse"','Content-Length':Buffer.byteLength(payload)}},res=>{res.on('error',()=>reject(connectionError()));const chunks=[];let size=0;res.on('data',chunk=>{size+=chunk.length;if(size>16000000)req.destroy(new Error('large'));else chunks.push(chunk)});res.on('end',()=>res.statusCode===200?resolve(Buffer.concat(chunks).toString('utf8')):reject(connectionError()));});req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',()=>reject(connectionError()));req.end(payload)});
 return parseDistribution(response);
}

export function parseDistributedRecord(d){
 if(!/^\d{15}$/.test(d.nsu)||typeof d.schema!=='string'||/<!DOCTYPE|<!ENTITY/i.test(d.xml))deny('Documento de distribuição inválido.',502);
 const root=xmlParser.parse(d.xml);
 if(d.schema.startsWith('resNFe')){
  const r=root.resNFe;if(!r||!/^\d{44}$/.test(r.chNFe||'')||!/^\d+(\.\d{1,2})?$/.test(r.vNF||'')||!/^\d{4}-\d{2}-\d{2}T/.test(r.dhEmi||''))deny('Resumo da SEFAZ inválido.',502);
  const totalCents=Math.round(Number(r.vNF)*100);if(!Number.isSafeInteger(totalCents))deny('Valor de resumo inválido.',502);
  return {key:r.chNFe,summary:{key:r.chNFe,number:String(Number(r.chNFe.slice(25,34))),series:String(Number(r.chNFe.slice(22,25))),issued:String(r.dhEmi).slice(0,10),supplierName:r.xNome,supplierDocument:r.CNPJ||r.CPF,recipientDocument:COMPANY,totalCents,summary:true,sefazStatus:r.cSitNFe}};
 }
 const proc=root.procEventoNFe,detail=proc?.evento?.infEvento,returned=proc?.retEvento?.infEvento,summary=root.resEvento;
 if(detail||summary){const r=detail||summary,key=r.chNFe;if(!/^\d{44}$/.test(key||''))deny('Chave do evento inválida.',502);const status=returned?.cStat||summary?.cStat;return {key,event:{type:r.tpEvento,name:r.detEvento?.descEvento||r.xEvento||r.tpEvento,date:r.dhEvento||r.dhRecbto||'',status:status||'',protocol:returned?.nProt||r.nProt||'',accepted:['135','155'].includes(status)||!!summary}};}
 return {key:root.nfeProc?.protNFe?.infProt?.chNFe||null};
}
