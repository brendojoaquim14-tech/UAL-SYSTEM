import forge from 'node-forge';
import {randomBytes,scryptSync,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {deny} from './access.mjs';
import {COMPANY} from './fiscal.mjs';
export function readCertificate(pfx,password){
 if(typeof password!=='string'||!password||password.length>200)deny('Informe a senha do certificado.');
 if(!Buffer.isBuffer(pfx)||!pfx.length||pfx.length>1000000)deny('Selecione certificado A1 de até 1 MB.');
 let store;try{store=forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(pfx.toString('binary')),password);}catch{deny('Certificado ou senha inválidos.');}
 const keys=[...Object.values(store.getBags({bagType:forge.pki.oids.pkcs8ShroudedKeyBag})).flat(),...Object.values(store.getBags({bagType:forge.pki.oids.keyBag})).flat()].map(b=>b.key).filter(Boolean);
 const certificates=Object.values(store.getBags({bagType:forge.pki.oids.certBag})).flat().map(b=>b.cert).filter(Boolean);
 const key=keys[0],cert=certificates.find(c=>key?.n&&c.publicKey.n?.equals(key.n));if(!key||!cert)deny('O A1 precisa conter chave privada e certificado correspondentes.');
 const subject=cert.subject.getField('CN')?.value||'';if(!subject.includes(COMPANY))deny('O certificado não identifica o CNPJ da UAL.');
 if(cert.validity.notAfter<=new Date()||cert.validity.notBefore>new Date())deny('Certificado vencido ou ainda não válido.');
 const der=Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(),'binary');
 return {metadata:{subject,document:COMPANY,expires:cert.validity.notAfter.toISOString(),fingerprint:createHash('sha256').update(der).digest('hex')}};
}
export function sealCertificate(pfx,password){const salt=randomBytes(16),iv=randomBytes(12),key=scryptSync(password,salt,32),cipher=createCipheriv('aes-256-gcm',key,iv);try{return {salt:salt.toString('base64'),iv:iv.toString('base64'),data:Buffer.concat([cipher.update(pfx),cipher.final()]).toString('base64'),tag:cipher.getAuthTag().toString('base64')};}finally{key.fill(0)}}
export function openCertificate(e,password){if(typeof password!=='string'||!password||password.length>200)deny('Informe a senha do certificado.');const key=scryptSync(password,Buffer.from(e.salt,'base64'),32);try{const c=createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'base64'));c.setAuthTag(Buffer.from(e.tag,'base64'));return Buffer.concat([c.update(Buffer.from(e.data,'base64')),c.final()]);}catch{deny('Senha do certificado inválida.');}finally{key.fill(0)}}
