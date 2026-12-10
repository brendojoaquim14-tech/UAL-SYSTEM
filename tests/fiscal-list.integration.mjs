import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {setup} from './profiles-fixture.mjs';

test('annual fiscal list and XLSX hide only fully paid received invoices, including key matches',async()=>{
 const f=await setup(),call=(path,body)=>f.request(path,{cookie:f.cookies.admin,body}),json=async(path,body)=>{const r=await call(path,body);assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  const supplier=(await f.query("INSERT INTO suppliers(document,name) VALUES('11222333000181','Fornecedor') RETURNING id")).rows[0].id;
  async function add(n,issued,{payment='',unlinked=false,direction='recebida',party='Fornecedor',cents=10000}={}){
   const key=String(n).padStart(44,'0'),document={number:String(n).padStart(6,'0'),series:'001',issued,totalCents:cents,supplierName:party,supplierDocument:'11222333000181',recipient:{xNome:'Cliente'},recipientDocument:'28609966000140',items:[],reference:{pag:{detPag:{tPag:'01',vPag:'100.00'}}}};
   let incoming=null;
   if(payment){incoming=(await f.query("INSERT INTO incoming_invoices(access_key,supplier_id,document,xml,xml_hash,status,created_by) VALUES($1,$2,$3,$4,'fixture','Entrada dada','admin') RETURNING id",[key,supplier,JSON.stringify(document),Buffer.from('fixture')])).rows[0].id;
    if(payment!=='none')for(let i=1;i<=2;i++)await f.query('INSERT INTO payables(invoice_id,position,installment,due,amount_cents,paid_on) VALUES($1,$2,$3,$4,5000,$5)',[incoming,i,String(i),'2026-01-01',payment==='paid'||i===1?'2026-01-01':null]);
   }
   const row=(await f.query("INSERT INTO fiscal_documents(access_key,direction,document,xml,source,actor,incoming_id) VALUES($1,$2,$3,$4,'Teste','admin',$5) RETURNING id",[key,direction,JSON.stringify(document),Buffer.from('fixture'),unlinked?null:incoming])).rows[0];return {...row,incoming};
  }
  await add(1,'2026-01-01');const paid=await add(2,'2026-12-31',{payment:'paid'});await add(3,'2026-06-01',{payment:'partial'});await add(4,'2026-01-10',{payment:'none'});await add(5,'2025-12-31');await add(6,'2027-01-01');await add(7,'2026-06-03',{payment:'paid',unlinked:true});await add(8,'2026-12-31',{direction:'emitida'});
  const filter='direction=recebida&from=2026-01-01&to=2026-12-31',list=await json('fiscal-list?'+filter);
  assert.equal(list.total,3);assert.equal(list.cents,'30000');assert.deepEqual(list.rows.map(r=>r.document.number).sort(),['000001','000003','000004']);
  assert.equal((await json('fiscal-list?direction=emitida&from=2026-01-01&to=2026-12-31')).total,1);
  assert.equal((await json('fiscal-document?id='+paid.id)).document.number,'000002');
  const output=await call('fiscal-export?'+filter),book=new ExcelJS.Workbook();assert.equal(output.status,200);await book.xlsx.load(Buffer.from(await output.arrayBuffer()));const sheet=book.worksheets[0];
  assert.equal(sheet.views[0].showGridLines,false);assert.notEqual(sheet.pageSetup.showGridLines,true);assert.equal(sheet.getCell('B4').value,'000003');assert.equal(sheet.getCell('C4').value,'001');assert.equal(sheet.getCell('H4').value,String(3).padStart(44,'0'));assert.equal(sheet.getCell('F7').value,300);assert.equal(sheet.getCell('A6').value.toISOString().slice(0,10),'2026-01-01');
  const installment=(await f.query('SELECT id,version FROM payables WHERE invoice_id=$1 ORDER BY id LIMIT 1',[paid.incoming])).rows[0];await json('payables',{...installment,reverse:true,notes:'Estorno de pagamento para conferência'});assert.equal((await json('fiscal-list?'+filter)).total,4);
  assert.equal((await call('fiscal-list?from=2026-12-31&to=2026-01-01')).status,400);assert.equal((await call('fiscal-export?from=2026-12-31&to=2026-01-01')).status,400);
  assert.equal((await f.request('fiscal-export?'+filter,{cookie:f.cookies.consulta})).status,403);
  for(let i=100;i<201;i++)await add(i,'2026-06-01',{party:'Lote paginado',cents:100});
  const many=await json('fiscal-list?'+filter+'&q=Lote');assert.equal(many.total,101);assert.equal(many.rows.length,100);
  const all=new ExcelJS.Workbook();await all.xlsx.load(Buffer.from(await (await call('fiscal-export?'+filter+'&q=Lote')).arrayBuffer()));assert.equal(all.worksheets[0].rowCount,105);assert.equal(all.worksheets[0].getCell('F105').value,101);
 }finally{await f.pg.close();}
});
