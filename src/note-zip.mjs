import {notePdf} from './note-pdf.mjs';
function crc32(buffer){let c=0xffffffff;for(const b of buffer){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function pdfZip(rows){
 const chunks=[],directory=[];let offset=0;
 for(const r of rows){const data=Buffer.from(notePdf(r)),name=Buffer.from('NF-e-'+String(r.document.number||'').replace(/[^0-9]/g,'')+'-'+r.access_key+'.pdf'),crc=crc32(data),h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(33,12);h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(name.length,26);
 const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(33,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);directory.push(c,name);chunks.push(h,name,data);offset+=h.length+name.length+data.length;
 }const central=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(rows.length,8);end.writeUInt16LE(rows.length,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);return new Uint8Array(Buffer.concat([...chunks,central,end]));
}