import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {createHash} from 'node:crypto';
import {deny} from './access.mjs';
const list=x=>x===undefined?[]:Array.isArray(x)?x:[x];
const scalar=(x,label,required=true)=>{if(typeof x!=='string'||(required&&!x.trim())){if(!required&&x===undefined)return '';deny('Campo inválido no XML: '+label)}return x.trim()};
export const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export function money(value){const s=String(value??'');if(!/^\d{1,13}(\.\d{1,2})?$/.test(s))deny('Valor monetário inválido.');const [a,b='']=s.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));if(!Number.isSafeInteger(n))deny('Valor fora do limite.');return n;}
export function validDocument(value){
 const s=String(value??'').replace(/\D/g,'');if(![11,14].includes(s.length)||/^(\d)\1+$/.test(s))return false;
 const digit=(part,weights)=>{const sum=[...part].reduce((n,c,i)=>n+Number(c)*weights[i],0),r=sum%11;return r<2?0:11-r};
 const base=s.length===14?12:9;
 const weights=s.length===14?[5,4,3,2,9,8,7,6,5,4,3,2]:[10,9,8,7,6,5,4,3,2];
 if(digit(s.slice(0,base),weights)!==Number(s[base]))return false;
 return digit(s.slice(0,base+1),s.length===14?[6,...weights]:[11,...weights])===Number(s[base+1]);
}
export function parseNfe(base64,recipients){
 if(typeof base64!=='string'||base64.length>2800000||!/^[A-Za-z0-9+/]*={0,2}$/.test(base64))deny('Selecione um XML de até 2 MB.');
 const bytes=Buffer.from(base64,'base64');if(bytes.length===0||bytes.length>2000000)deny('Selecione um XML de até 2 MB.');
 let xml;try{xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{deny('O XML deve estar em UTF-8.')}
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))deny('Declarações externas não são aceitas no XML.');
 if(XMLValidator.validate(xml)!==true)deny('XML inválido ou incompleto.');
 let parsed;try{parsed=new XMLParser({ignoreAttributes:false,removeNSPrefix:true,parseTagValue:false,parseAttributeValue:false,trimValues:true}).parse(xml)}catch{deny('Não foi possível ler o XML.')}
 const proc=parsed.nfeProc,inf=proc?.NFe?.infNFe,protocol=proc?.protNFe?.infProt;
 if(!inf||Array.isArray(inf)||!protocol||!['100','150'].includes(protocol.cStat))deny('Importe o XML completo da NF-e autorizada, com protocolo.');
 const key=scalar(inf['@_Id'],'chave').replace(/^NFe/,'');
 if(!/^\d{44}$/.test(key)||protocol.chNFe!==key)deny('Chave da NF-e e protocolo não conferem.');
 let sum=0;for(let i=42,w=2;i>=0;i--,w=w===9?2:w+1)sum+=Number(key[i])*w;const dv=sum%11<2?0:11-sum%11;
 if(Number(key[43])!==dv)deny('Dígito da chave da NF-e inválido.');
 if(inf.ide?.mod!=='55'||inf.ide?.tpAmb!=='1'||protocol.tpAmb!=='1')deny('Importe uma NF-e modelo 55 de produção.');
 const document=scalar(inf.dest?.CNPJ??inf.dest?.CPF,'documento do destinatário');
 if(!recipients.length)deny('Cadastre primeiro o CNPJ da Uruás em Destinatários aceitos.');
 if(!recipients.includes(document))deny('Esta nota não está destinada a um CNPJ/CPF autorizado da Uruás.');
 const supplierDocument=scalar(inf.emit?.CNPJ??inf.emit?.CPF,'documento do fornecedor');
 if(!validDocument(document)||!validDocument(supplierDocument))deny('Documento do emitente ou destinatário inválido.');
 const number=scalar(inf.ide?.nNF,'número'),series=scalar(inf.ide?.serie,'série');
 if(!/^\d{1,9}$/.test(number)||!/^\d{1,3}$/.test(series)||key.slice(6,20)!==supplierDocument.padStart(14,'0')||key.slice(20,22)!=='55'||key.slice(22,25)!==series.padStart(3,'0')||key.slice(25,34)!==number.padStart(9,'0'))deny('Dados da nota não conferem com a chave.');
 const issued=scalar(inf.ide?.dhEmi??inf.ide?.dEmi,'emissão').slice(0,10);if(!dateOK(issued))deny('Data de emissão inválida.');
 const items=list(inf.det).map(det=>{const p=det.prod||{},line=scalar(det['@_nItem'],'número do item'),quantity=scalar(p.qCom,'quantidade'),unitPrice=scalar(p.vUnCom,'valor unitário');
 if(!/^\d{1,4}$/.test(line)||Number(line)<1||!/^\d+(\.\d{1,4})?$/.test(quantity)||Number(quantity)<=0||!/^\d+(\.\d{1,10})?$/.test(unitPrice))deny('Item, quantidade ou valor unitário inválido no XML.');
 return {ncm:p.NCM||'',cfop:p.CFOP||'',cest:p.CEST||'',ean:p.cEAN||'',taxUnit:p.uTrib||'',taxQuantity:p.qTrib||'',taxes:det.imposto||{},fiscalProduct:p,line,code:scalar(p.cProd,'código'),description:scalar(p.xProd,'produto'),unit:scalar(p.uCom,'unidade'),quantity,unitPrice,totalCents:money(p.vProd)};});
 if(!items.length||items.length>1000||new Set(items.map(x=>x.line)).size!==items.length)deny('Itens da NF-e inválidos.');
 const installments=list(inf.cobr?.dup).map((d,i)=>{const due=scalar(d.dVenc,'vencimento',false);if(due&&!dateOK(due))deny('Vencimento inválido no XML.');return {number:scalar(d.nDup,'duplicata',false)||String(i+1),due,totalCents:money(d.vDup)};});
 return {bytes,hash:createHash('sha256').update(bytes).digest('hex'),document:{key,number,series,issued,supplierDocument,supplierName:scalar(inf.emit.xNome,'fornecedor'),recipientDocument:document,recipientName:scalar(inf.dest.xNome,'destinatário',false),totalCents:money(inf.total?.ICMSTot?.vNF),items,installments,protocol:scalar(protocol.nProt,'protocolo')}};
}
