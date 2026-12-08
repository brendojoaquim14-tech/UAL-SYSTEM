import {deny} from './access.mjs';
const hex=buf=>Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');
async function hash(pass,salt){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},key,256));
}
function passwordCheck(s){if(typeof s!=='string'||s.length<8||s.length>200)deny('Use uma senha de 8 a 200 caracteres.')}

export {hash,passwordCheck};
