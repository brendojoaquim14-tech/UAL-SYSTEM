import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {createHash} from 'node:crypto';
import {parseNfe,validDocument,money} from './nfe.mjs';
import {deny} from './access.mjs';
export const COMPANY='32565444000160';
export const xmlParser=new XMLParser({ignoreAttributes:false,removeNSPrefix:true,parseTagValue:false,parseAttributeValue:false,trimValues:true});
export const asList=x=>x===undefined?[]:Array.isArray(x)?x:[x];
export function fiscalReferenceInfo(document){
 const reference=document.reference||{},purpose=String(reference.ide?.finNFe||document.purpose||'1');
 const keys=[...asList(reference.ide?.NFref).map(r=>r?.refNFe),...asList(reference.det).flatMap(d=>asList(d?.DFeReferenciado).map(r=>r?.chaveAcesso||r?.refNFe))];
 return {purpose,referencedKeys:[...new Set(keys.filter(key=>typeof key==='string'&&/^\d{44}$/.test(key)))],referencesVersion:1};
}
export function parseFiscal(file,recipients=[COMPANY]){
 if(typeof file!=='string'||file.length>2800000)deny('Selecione XML de até 2 MB.');
 const bytes=Buffer.from(file,'base64'),xml=bytes.toString('utf8');
 if(/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)deny('XML inválido.');
 const root=xmlParser.parse(xml),inf=root.nfeProc?.NFe?.infNFe;if(!inf||Array.isArray(inf))deny('Importe NF-e modelo 55 autorizada com protocolo. NFS-e usa integração própria.');
 const emitter=String(inf.emit?.CNPJ||inf.emit?.CPF||''),recipient=String(inf.dest?.CNPJ||inf.dest?.CPF||'');
 const outgoing=recipients.includes(emitter),incoming=recipients.includes(recipient);
 if(!outgoing&&!incoming)deny('A UAL não é emitente nem destinatária deste XML.');
 const parsed=parseNfe(file,[recipient]);
 const document={...parsed.document,direction:outgoing?'emitida':'recebida',model:'55',nature:inf.ide.natOp,emitter:inf.emit,recipient:inf.dest,reference:{ide:inf.ide,emit:inf.emit,dest:inf.dest,det:asList(inf.det),transp:inf.transp||{},pag:inf.pag||{},infAdic:inf.infAdic||{}},fiscalItems:asList(inf.det).map(d=>({line:String(d['@_nItem']),code:d.prod.cProd,name:d.prod.xProd,unit:d.prod.uCom,ncm:d.prod.NCM,cfop:d.prod.CFOP,taxes:d.imposto,quantity:d.prod.qCom,unitPrice:d.prod.vUnCom,totalCents:money(d.prod.vProd)}))};
 Object.assign(document,fiscalReferenceInfo(document));return {...parsed,document};
}
export function validateParty(b){
 const document=String(b.document||'').replace(/\D/g,''),name=String(b.name||'').trim();
 if(!validDocument(document)||!name||name.length>250||(b.customer!==true&&b.supplier!==true))deny('Confira documento, nome e tipo do cadastro.');
 const data=b.data||{};if(typeof data!=='object'||Array.isArray(data)||JSON.stringify(data).length>20000)deny('Dados do cadastro inválidos.');
 return {document,name,customer:b.customer===true,supplier:b.supplier===true,data};
}
export function validateFiscalProduct(b){
 const name=String(b.name||'').trim(),code=String(b.source_code||'').trim(),unit=String(b.unit||'').trim(),ncm=String(b.ncm||'');
 if(!name||name.length>300||!code||code.length>60||!unit||unit.length>6||ncm&&!/^\d{8}$/.test(ncm)||!['produto','servico'].includes(b.kind))deny('Confira descrição, código, unidade, NCM e tipo.');
 const stock=b.stock_product_id===null||b.stock_product_id===''||b.stock_product_id===undefined?null:Number(b.stock_product_id);if(stock!==null&&(!Number.isSafeInteger(stock)||stock<1))deny('Produto de estoque inválido.');
 return {name,source_code:code,unit,ncm,kind:b.kind,stock_product_id:b.kind==='servico'?null:stock};
}
export function lineTotalCents(quantity,unitPrice){const [qa,qb='']=String(quantity).split('.'),[pa,pb='']=String(unitPrice).split('.');const numerator=BigInt(qa+qb)*BigInt(pa+pb)*100n,denominator=10n**BigInt(qb.length+pb.length);const cents=Number((numerator+denominator/2n)/denominator);if(!Number.isSafeInteger(cents))deny('Valor acima do limite.');return cents;}
export function validateDraft(b){
 const d=b.document;if(!d||!Number.isSafeInteger(d.customerId)||!Array.isArray(d.items)||!d.items.length||d.items.length>200)deny('Selecione cliente e itens.');
 if(!String(d.nature||'').trim()||String(d.nature).length>120)deny('Informe a natureza da operação.');
 const items=d.items.map(i=>{const quantity=String(i.quantity).replace(',','.'),unitPrice=String(i.unitPrice).replace(',','.');if(!Number.isSafeInteger(i.productId)||!/^\d{1,10}(\.\d{1,4})?$/.test(quantity)||Number(quantity)<=0||!/^\d{1,10}(\.\d{1,10})?$/.test(unitPrice)||!/^[1-7]\d{3}$/.test(i.cfop||''))deny('Revise produto, quantidade, preço e CFOP.');const totalCents=lineTotalCents(quantity,unitPrice);if(!Number.isSafeInteger(totalCents))deny('Valor acima do limite.');return {productId:i.productId,quantity,unitPrice,cfop:i.cfop,totalCents};});
 const totalCents=items.reduce((a,i)=>a+i.totalCents,0);if(!Number.isSafeInteger(totalCents))deny('Total acima do limite.');
 return {customerId:d.customerId,nature:String(d.nature).trim(),items,totalCents,notes:String(d.notes||'').slice(0,4000),referenceId:Number.isSafeInteger(d.referenceId)?d.referenceId:null};
}
