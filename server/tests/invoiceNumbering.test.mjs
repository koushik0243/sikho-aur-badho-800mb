import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatInvoiceNo, invoiceSeq, isInvoiceIssued, orderInvoiceBlocker, isDuplicateInvoiceNo, issueInvoiceNumber,
} from '../invoices/invoice_number.js';

// A tiny in-memory stand-in for the Invoice / Order models: just the queries
// issueInvoiceNumber makes, a unique index on invoice_no like the real one, and a pause before
// every read and write so concurrent calls interleave the way they can on a real database.
const tick = () => new Promise(resolve => setImmediate(resolve));

function matches(doc, filter) {
  return Object.entries(filter).every(([key, cond]) => {
    const value = doc[key];
    if (cond && typeof cond === 'object' && '$regex' in cond) return new RegExp(cond.$regex).test(value ?? '');
    if (cond === null) return value == null;
    return String(value) === String(cond);
  });
}

function query(result) {
  const q = { sort: () => q, select: () => q, lean: async () => { await tick(); return result() ? { ...result() } : null; } };
  return q;
}

function fakeModels(invoices) {
  const docs = invoices.map(d => ({ ...d }));
  const orderUpdates = [];
  const Invoice = {
    docs,
    findOne(filter) {
      return query(() => {
        const found = docs.filter(d => matches(d, filter));
        return found.sort((a, b) => String(b.invoice_no).localeCompare(String(a.invoice_no)))[0];
      });
    },
    findOneAndUpdate(filter, update) {
      return {
        lean: async () => {
          await tick();
          const doc = docs.find(d => matches(d, filter));
          if (!doc) return null;
          const next = update.$set.invoice_no;
          if (docs.some(d => d !== doc && d.invoice_no === next)) {
            throw Object.assign(new Error('E11000 duplicate key error index: invoice_no_1'), { code: 11000, keyPattern: { invoice_no: 1 } });
          }
          Object.assign(doc, update.$set);
          return { ...doc };
        },
      };
    },
  };
  const Order = { updateOne: async (filter, update) => { await tick(); orderUpdates.push({ filter, update }); } };
  return { models: { Invoice, Order }, docs, orderUpdates };
}

const NOW = new Date('2026-12-16T10:00:00+05:30');   // financial year 2026-27

test('invoice numbers are INV-<financial year>-<5 digits>, at most 16 characters', () => {
  assert.equal(formatInvoiceNo('2627', 42), 'INV-2627-00042');
  assert.ok(formatInvoiceNo('2627', 99999).length <= 16);
  assert.equal(invoiceSeq('INV-2627-00042'), 42);
  assert.equal(invoiceSeq('INV-2627-00042', '2627'), 42);
  assert.equal(invoiceSeq('INV-2627-00042', '2526'), null);
  assert.equal(invoiceSeq('INV-1781870833697-3232'), null);   // older numbers are not in the series
  assert.equal(invoiceSeq('INV-2627-00042-R2'), null);
});

test('an invoice counts as issued once it is paid, refunded or numbered', () => {
  assert.equal(isInvoiceIssued({ payment_status: 'pending' }), false);
  assert.equal(isInvoiceIssued({ payment_status: 'failed' }), false);
  assert.equal(isInvoiceIssued({ payment_status: 'paid' }), true);
  assert.equal(isInvoiceIssued({ payment_status: 'refunded' }), true);
  assert.equal(isInvoiceIssued({ payment_status: 'pending', invoice_no: 'INV-2627-00001' }), true);
});

test('deleted, failed, canceled and refunded orders cannot get a paid invoice', () => {
  assert.equal(orderInvoiceBlocker({ order_no: 'ORD-2627-00001', status: 'success' }), null);
  assert.equal(orderInvoiceBlocker({ order_no: 'ORD-2627-00001', status: 'pending' }), null);
  assert.match(orderInvoiceBlocker({ order_no: 'ORD-2627-00001', status: 'canceled' }), /ORD-2627-00001 is canceled/);
  assert.match(orderInvoiceBlocker({ status: 'failed' }), /failed/);
  assert.match(orderInvoiceBlocker({ status: 'success', deletedAt: new Date() }), /deleted/);
  assert.match(orderInvoiceBlocker(null), /not found/);
});

test('only a duplicate invoice_no counts as a number clash', () => {
  assert.equal(isDuplicateInvoiceNo({ code: 11000, keyPattern: { invoice_no: 1 } }), true);
  assert.equal(isDuplicateInvoiceNo({ code: 11000, keyPattern: { order_no: 1 } }), false);
  assert.equal(isDuplicateInvoiceNo({ code: 121 }), false);
});

test('a paid invoice gets the next number after the highest one given this year (deleted ones included)', async () => {
  const { models, docs, orderUpdates } = fakeModels([
    { _id: 'a', invoice_no: 'INV-2627-00001', payment_status: 'paid' },
    { _id: 'b', invoice_no: 'INV-2627-00002', payment_status: 'paid', deletedAt: new Date() },
    { _id: 'old', invoice_no: 'INV-1781870833697-3232', payment_status: 'paid' },
    { _id: 'last-year', invoice_no: 'INV-2526-00077', payment_status: 'paid' },
    { _id: 'new', payment_status: 'paid', order_id: 'order-1' },
  ]);
  const issued = await issueInvoiceNumber('new', { now: NOW, models });
  assert.equal(issued.invoice_no, 'INV-2627-00003');
  assert.deepEqual(issued.issued_at, NOW);
  assert.equal(docs.find(d => d._id === 'new').invoice_no, 'INV-2627-00003');
  assert.equal(orderUpdates.length, 1);
  assert.equal(orderUpdates[0].update.$set.invoice_no, 'INV-2627-00003');
});

test('the first invoice of a financial year is 00001', async () => {
  const { models } = fakeModels([{ _id: 'new', payment_status: 'paid' }]);
  assert.equal((await issueInvoiceNumber('new', { now: new Date('2027-04-01T09:00:00+05:30'), models })).invoice_no, 'INV-2728-00001');
});

test('an unpaid invoice gets no number, and a numbered one keeps its number', async () => {
  const { models, docs } = fakeModels([
    { _id: 'pending', payment_status: 'pending' },
    { _id: 'failed', payment_status: 'failed' },
    { _id: 'done', payment_status: 'paid', invoice_no: 'INV-2627-00005' },
  ]);
  assert.equal((await issueInvoiceNumber('pending', { now: NOW, models })).invoice_no, undefined);
  assert.equal((await issueInvoiceNumber('failed', { now: NOW, models })).invoice_no, undefined);
  assert.equal((await issueInvoiceNumber('done', { now: NOW, models })).invoice_no, 'INV-2627-00005');
  assert.equal(docs.filter(d => d.invoice_no).length, 1);
  assert.equal(await issueInvoiceNumber('missing', { now: NOW, models }), null);
});

test('invoices paid at the same moment get different, consecutive numbers', async () => {
  const ids = Array.from({ length: 8 }, (_, i) => `inv-${i}`);
  const { models, docs } = fakeModels(ids.map(_id => ({ _id, payment_status: 'paid' })));
  const results = await Promise.all(ids.map(id => issueInvoiceNumber(id, { now: NOW, models })));
  const numbers = results.map(r => r.invoice_no).sort();
  assert.deepEqual(numbers, ids.map((_, i) => formatInvoiceNo('2627', i + 1)));
  assert.equal(new Set(docs.map(d => d.invoice_no)).size, ids.length);
});

test('the same invoice confirmed twice at once (browser + webhook) gets exactly one number', async () => {
  const { models, docs, orderUpdates } = fakeModels([{ _id: 'rzp', payment_status: 'paid', order_id: 'order-9' }]);
  const [first, second] = await Promise.all([
    issueInvoiceNumber('rzp', { now: NOW, models }),
    issueInvoiceNumber('rzp', { now: NOW, models }),
  ]);
  assert.equal(first.invoice_no, 'INV-2627-00001');
  assert.equal(second.invoice_no, 'INV-2627-00001');
  assert.equal(docs.length, 1);
  assert.equal(orderUpdates.length, 1);   // only the call that numbered it stamps the order

  // The next invoice continues the series without a gap.
  docs.push({ _id: 'next', payment_status: 'paid' });
  assert.equal((await issueInvoiceNumber('next', { now: NOW, models })).invoice_no, 'INV-2627-00002');
});

// Order and invoice numbers have different formats and are tied by a common reference.
test('an order number is ORD- + the day + the day\'s running number, unlike INV-2627-00022', async () => {
  const { formatNumbers, istDay } = await import('../orders/order_number.js');
  assert.equal(formatNumbers('20261218', 7).order_no, 'ORD-20261218-0007');
  assert.equal(istDay(new Date('2026-12-17T20:00:00Z')), '20261218'); // 01:30 on the 18th in India
  assert.notEqual(formatNumbers('20261218', 22).order_no.slice(4), formatInvoiceNo('2627', 22).slice(4));
});

test('the common reference is REF- + 8 easy letters/digits, different each time', async () => {
  const { newReferenceNo, REFERENCE_RE } = await import('../orders/order_reference.js');
  const a = newReferenceNo();
  assert.match(a, REFERENCE_RE);
  assert.notEqual(a, newReferenceNo());
});
