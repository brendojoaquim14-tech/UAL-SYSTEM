import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';
import {fixtureXml} from './operations-fixtures.mjs';

test('receipt filters, fiscal detail and incoming invoices share the editable supplier default',async()=>{
 const f=await setup();
 const api=async(path,body)=>{
  const response=await f.request(path,{cookie:f.cookies.admin,body});
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 try{
  const parties=await api('fiscal-parties');
  const fuel=parties.find(p=>p.document==='05145037000121');
  const fertilizer=parties.find(p=>p.document==='11977831000215');
  assert.equal(fuel.default_note_type,'Abastecimento');
  assert.equal(fertilizer.default_note_type,'Adubo');
  const imported=[];
  for(const [index,party] of [fuel,fertilizer].entries()){
   const file=Buffer.from(fixtureXml(601+index,party.document)).toString('base64');
   const doc=await api('fiscal-import',{file});
   imported.push(doc.id);
   assert.equal((await api('fiscal-document?id='+doc.id)).note_type,party.default_note_type);
   const entry=await api('fiscal-entry',{id:doc.id});
   assert.equal((await api('invoice?id='+entry.id)).note_type,party.default_note_type);
  }
  const list=type=>api('fiscal-list?direction=recebida&noteType='+encodeURIComponent(type));
  assert.deepEqual((await list('Abastecimento')).rows.map(r=>r.id),[imported[0]]);
  assert.deepEqual((await list('Adubo')).rows.map(r=>r.id),[imported[1]]);
  await api('fiscal-parties',{...fuel,defaultNoteType:'Outros'});
  assert.equal((await list('Abastecimento')).total,0);
  assert.equal((await list('Outros')).total,1);
  await api('fiscal-note-type',{id:imported[0],noteType:'Serviço'});
  const edited=(await api('fiscal-parties')).find(p=>p.id===fuel.id);
  await api('fiscal-parties',{...edited,defaultNoteType:'Abastecimento'});
  assert.equal((await list('Serviço')).total,1);
  assert.equal((await list('Abastecimento')).total,0);
 }finally{await f.pg.close()}
});
