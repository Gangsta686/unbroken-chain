'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PaymentError,
  createInvoice,
  defaultsForRegion,
  detectDeviceRegion,
  formatAmount,
  isHttpsUrl,
  pollInvoice,
  regionFromLocale,
  sanitizeAmount,
} = require('../lib/payments');

const NBSP = ' ';

test('regionFromLocale picks a provider region', () => {
  assert.equal(regionFromLocale({ regionCode: 'ru' }), 'ru');
  assert.equal(regionFromLocale({ regionCode: 'KZ' }), 'ru');
  assert.equal(regionFromLocale({ regionCode: 'DE' }), 'eu');
  assert.equal(regionFromLocale({ currencyCode: 'EUR' }), 'eu');
  assert.equal(regionFromLocale({ regionCode: 'US' }), 'global');
  assert.equal(regionFromLocale(), 'global');
});

test('detectDeviceRegion falls back to global outside the app', () => {
  assert.equal(detectDeviceRegion(), 'global');
});

test('defaultsForRegion returns the region or global', () => {
  assert.equal(defaultsForRegion('ru').currency, 'RUB');
  assert.equal(defaultsForRegion('ru').provider, 'cryptocloud');
  assert.equal(defaultsForRegion('eu').currency, 'EUR');
  assert.equal(defaultsForRegion('mars').currency, 'USD');
});

test('sanitizeAmount accepts spaces and commas, rejects junk and limits', () => {
  assert.deepEqual(sanitizeAmount('1 000', 'RUB'), { ok: true, amount: 1000 });
  assert.deepEqual(sanitizeAmount('10,5', 'EUR'), { ok: true, amount: 10.5 });
  assert.deepEqual(sanitizeAmount(500, 'RUB'), { ok: true, amount: 500 });
  assert.deepEqual(sanitizeAmount('abc', 'RUB'), { ok: false, error: 'invalid' });
  assert.deepEqual(sanitizeAmount('-5', 'USD'), { ok: false, error: 'invalid' });
  assert.deepEqual(sanitizeAmount('1.999', 'USD'), { ok: false, error: 'invalid' });
  assert.deepEqual(sanitizeAmount('50', 'RUB'), { ok: false, error: 'too_small' });
  assert.deepEqual(sanitizeAmount('5000', 'EUR'), { ok: false, error: 'too_large' });
});

test('formatAmount groups digits and places the symbol', () => {
  assert.equal(formatAmount(1250, 'RUB'), `1${NBSP}250${NBSP}₽`);
  assert.equal(formatAmount(10.5, 'EUR'), '€10.50');
  assert.equal(formatAmount(5, 'USD'), '$5');
  assert.equal(formatAmount(-300, 'RUB'), `−300${NBSP}₽`);
  assert.equal(formatAmount('x', 'RUB'), `0${NBSP}₽`);
});

test('isHttpsUrl only allows https links', () => {
  assert.equal(isHttpsUrl('https://pay.example.com/x'), true);
  assert.equal(isHttpsUrl('http://pay.example.com'), false);
  assert.equal(isHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isHttpsUrl(undefined), false);
});

const fakeFunctions = (result) => ({
  functions: { invoke: async (name, opts) => ({ ...result, _called: { name, opts } }) },
});

test('createInvoice returns a valid invoice', async () => {
  const invoice = { invoice_id: 'i1', pay_url: 'https://pay.example.com/i1' };
  const data = await createInvoice({ supabase: fakeFunctions({ data: invoice, error: null }), amount: 500, currency: 'RUB', region: 'ru' });
  assert.equal(data.invoice_id, 'i1');
});

test('createInvoice reads the error code from the function response', async () => {
  const error = { context: { json: async () => ({ error: 'amount_too_small' }) } };
  await assert.rejects(
    createInvoice({ supabase: fakeFunctions({ data: null, error }), amount: 1, currency: 'RUB', region: 'ru' }),
    (e) => e instanceof PaymentError && e.code === 'amount_too_small'
  );
});

test('createInvoice rejects a non-https pay link', async () => {
  const invoice = { invoice_id: 'i1', pay_url: 'intent://evil' };
  await assert.rejects(
    createInvoice({ supabase: fakeFunctions({ data: invoice, error: null }), amount: 500, currency: 'RUB', region: 'ru' }),
    (e) => e.code === 'invoice_malformed'
  );
});

test('createInvoice needs a client', async () => {
  await assert.rejects(createInvoice({ supabase: null }), (e) => e.code === 'not_configured');
});

function fakeInvoiceTable(statuses) {
  let call = 0;
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => {
      const status = statuses[Math.min(call, statuses.length - 1)];
      call += 1;
      if (status instanceof Error) return { data: null, error: status };
      return { data: { id: 'i1', status }, error: null };
    },
  };
  return { from: () => query };
}

test('pollInvoice stops when the invoice is paid', async () => {
  const ticks = [];
  const res = await pollInvoice({
    supabase: fakeInvoiceTable(['pending', new Error('net'), 'paid']),
    invoiceId: 'i1',
    sleep: async () => {},
    onTick: (inv) => ticks.push(inv && inv.status),
  });
  assert.equal(res.status, 'paid');
  assert.deepEqual(ticks, ['pending', 'pending', 'paid']);
});

test('pollInvoice times out and can be cancelled', async () => {
  let clock = 0;
  const timeout = await pollInvoice({
    supabase: fakeInvoiceTable(['pending']),
    invoiceId: 'i1',
    timeoutMs: 10,
    sleep: async () => { clock += 5; },
    now: () => clock,
  });
  assert.equal(timeout.status, 'timeout');
  const cancelled = await pollInvoice({
    supabase: fakeInvoiceTable(['pending']),
    invoiceId: 'i1',
    isCancelled: () => true,
  });
  assert.equal(cancelled.status, 'cancelled');
});
