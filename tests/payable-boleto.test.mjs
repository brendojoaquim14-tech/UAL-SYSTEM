import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './profiles-fixture.mjs';
import {fixtureXml} from './operations-fixtures.mjs';

test('confirmed installments retain their dates, cents and individual boleto flags in accounts payable', async () => {
 const f = await setup();
 const request = async (route, body) => {
  const response = await f.request(route, {cookie: f.cookies.admin, body});
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
 };
 try {
  const doc = await request('fiscal-import', {file: Buffer.from(fixtureXml(817)).toString('base64')});
  const entry = await request('fiscal-entry', {id: doc.id});
  const invoice = await request('invoice?id=' + entry.id);
  assert.equal(invoice.document.issued, '2026-12-01');
  const plan = [
   {number: '001', due: '2026-12-31', totalCents: 6172, boleto: true},
   {number: '002', due: '2027-01-30', totalCents: 6173, boleto: false}
  ];
  const payload = {id: entry.id, version: invoice.version, mappings: invoice.mappings,
   conversions: invoice.stock_conversions, paymentPlan: plan};
  const listing = () => request('payables?status=open&q=817');
  await request('invoice', {...payload, confirm: false});
  assert.equal((await listing()).total, 0);
  const draft = await request('invoice?id=' + entry.id);
  assert.deepEqual(draft.payment_plan.installments, plan);
  const confirm = {...payload, version: draft.version, confirm: true};
  await request('invoice', confirm);
  const listed = await listing();
  assert.equal(listed.total, 2);
  assert.equal(Number(listed.cents), invoice.document.totalCents);
  assert.deepEqual(listed.rows.map(row => ({
   number: row.installment, due: row.due, totalCents: Number(row.amount_cents), boleto: row.boleto
  })), plan);
  assert.ok(listed.rows.every(row => !row.paid_on));
  assert.equal((await f.request('invoice', {cookie: f.cookies.admin, body: confirm})).status, 409);
  assert.equal((await listing()).total, 2);
 } finally {
  await f.pg.close();
 }
});
