'use strict';

// Tests for backend/supabase/functions/_shared/fx.ts (loaded through Node's TypeScript type stripping).
// Each test imports a fresh copy of the module, so the in-memory rate cache starts empty.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const FX_URL = pathToFileURL(path.join(__dirname, '..', 'backend', 'supabase', 'functions', '_shared', 'fx.ts')).href;
let copy = 0;
const loadFresh = () => import(`${FX_URL}?copy=${++copy}`);

const MINUTE = 60 * 1000;
const realFetch = globalThis.fetch;

/** Replaces fetch; `answer` is a function returning the next JSON body or throwing. */
function stubFetch(answer) {
  const calls = { count: 0 };
  globalThis.fetch = async () => {
    calls.count += 1;
    const body = answer();
    return { ok: true, status: 200, json: async () => body };
  };
  return calls;
}

// open.er-api.com answers "how much CCY for 1 RUB"; 0.0125 USD per RUB = 80 RUB per USD.
const ratesBody = (usdPerRub = 0.0125, eurPerRub = 0.0108) => ({
  result: 'success',
  rates: { RUB: 1, USD: usdPerRub, EUR: eurPerRub },
});

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test('RUB needs no rate request', async () => {
  const { getRateToRub } = await loadFresh();
  const calls = stubFetch(() => {
    throw new Error('should not be called');
  });
  assert.equal(await getRateToRub('rub'), 1);
  assert.equal(calls.count, 0);
});

test('takes the live rate and converts the amount', async () => {
  const { convertToRub } = await loadFresh();
  stubFetch(() => ratesBody());
  const res = await convertToRub(10, 'USD', 0);
  assert.equal(res.rate, 80);
  assert.equal(res.amount, 800);
});

test('a fresh cached rate is reused without a new request', async () => {
  const { getRateToRub } = await loadFresh();
  const calls = stubFetch(() => ratesBody());
  await getRateToRub('USD', 0);
  await getRateToRub('USD', 4 * MINUTE);
  assert.equal(calls.count, 1);
});

test('refuses when the rate service is down and nothing is cached', async () => {
  const { getRateToRub } = await loadFresh();
  stubFetch(() => {
    throw new Error('network down');
  });
  await assert.rejects(getRateToRub('USD', 0), { name: 'FxUnavailableError' });
});

test('refuses when the rate service answers with an error', async () => {
  const { getRateToRub } = await loadFresh();
  stubFetch(() => ({ result: 'error', 'error-type': 'quota-reached' }));
  await assert.rejects(getRateToRub('EUR', 0), { name: 'FxUnavailableError' });
});

test('uses a cached rate up to an hour old while the service is down', async () => {
  const { getRateToRub } = await loadFresh();
  let up = true;
  stubFetch(() => {
    if (!up) throw new Error('network down');
    return ratesBody();
  });
  assert.equal(await getRateToRub('USD', 0), 80);
  up = false;
  assert.equal(await getRateToRub('USD', 30 * MINUTE), 80);
});

test('refuses a cached rate older than an hour', async () => {
  const { getRateToRub } = await loadFresh();
  let up = true;
  stubFetch(() => {
    if (!up) throw new Error('network down');
    return ratesBody();
  });
  await getRateToRub('USD', 0);
  up = false;
  await assert.rejects(getRateToRub('USD', 2 * 60 * MINUTE), { name: 'FxUnavailableError' });
});

test('refuses an implausible rate instead of crediting it', async () => {
  const { getRateToRub } = await loadFresh();
  // 0.0002 USD per RUB = 5000 RUB per USD: a broken answer, not a real rate.
  stubFetch(() => ratesBody(0.0002));
  await assert.rejects(getRateToRub('USD', 0), { name: 'FxUnavailableError' });
});

test('never falls back to a fixed rate', async () => {
  const { getRateToRub } = await loadFresh();
  stubFetch(() => ({ result: 'success', rates: { RUB: 1 } }));
  await assert.rejects(getRateToRub('USD', 0), { name: 'FxUnavailableError' });
});
