'use strict';

// Tests for backend/supabase/functions/_shared/verify.ts (loaded through Node's TypeScript type stripping).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const VERIFY_URL = pathToFileURL(
  path.join(__dirname, '..', 'backend', 'supabase', 'functions', '_shared', 'verify.ts')
).href;
const load = () => import(VERIFY_URL);

const b64url = (input) => Buffer.from(input).toString('base64url');
const makeJwt = (payload, secret, header = { alg: 'HS256', typ: 'JWT' }) => {
  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(payload));
  const s = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
};

const NOW = 1_800_000_000;

test('timingSafeEqual compares strings', async () => {
  const { timingSafeEqual } = await load();
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
  assert.equal(timingSafeEqual(undefined, 'abc'), false);
});

test('verifyHs256Jwt accepts a valid CryptoCloud token', async () => {
  const { verifyHs256Jwt } = await load();
  const token = makeJwt({ id: 13, exp: NOW + 300 }, 'project-secret');
  const res = await verifyHs256Jwt(token, 'project-secret', NOW);
  assert.equal(res.ok, true);
  assert.equal(res.payload.id, 13);
});

test('verifyHs256Jwt rejects a missing token instead of failing open', async () => {
  const { verifyHs256Jwt } = await load();
  assert.deepEqual(await verifyHs256Jwt(undefined, 'secret', NOW), { ok: false, reason: 'no_token' });
  assert.deepEqual(await verifyHs256Jwt('', 'secret', NOW), { ok: false, reason: 'no_token' });
  assert.deepEqual(await verifyHs256Jwt('a.b.c', '', NOW), { ok: false, reason: 'no_secret' });
});

test('verifyHs256Jwt rejects forged, tampered, expired and alg-none tokens', async () => {
  const { verifyHs256Jwt } = await load();
  const forged = makeJwt({ id: 1, exp: NOW + 300 }, 'attacker-guess');
  assert.equal((await verifyHs256Jwt(forged, 'project-secret', NOW)).reason, 'bad_signature');

  const good = makeJwt({ id: 1, exp: NOW + 300 }, 'project-secret');
  const [h, , s] = good.split('.');
  const tampered = `${h}.${b64url(JSON.stringify({ id: 2, exp: NOW + 300 }))}.${s}`;
  assert.equal((await verifyHs256Jwt(tampered, 'project-secret', NOW)).reason, 'bad_signature');

  const expired = makeJwt({ id: 1, exp: NOW - 3600 }, 'project-secret');
  assert.equal((await verifyHs256Jwt(expired, 'project-secret', NOW)).reason, 'expired');

  const none = `${b64url(JSON.stringify({ alg: 'none' }))}.${b64url('{"id":1}')}.`;
  assert.equal((await verifyHs256Jwt(none, 'project-secret', NOW)).ok, false);

  assert.equal((await verifyHs256Jwt('not-a-jwt', 'project-secret', NOW)).reason, 'malformed');
  assert.equal((await verifyHs256Jwt('a.b!.c', 'project-secret', NOW)).reason, 'malformed');
});

const cryptomusSign = (body, apiKey, escapeSlashes) => {
  let json = JSON.stringify(body);
  if (escapeSlashes) json = json.replace(/\//g, '\\/');
  return crypto.createHash('md5').update(Buffer.from(json).toString('base64') + apiKey).digest('hex');
};

test('verifyCryptomusSign accepts PHP-style and plain JSON signatures', async () => {
  const { verifyCryptomusSign } = await load();
  const data = { uuid: 'u-1', order_id: 'o-1', status: 'paid', url: 'https://pay.example/x' };
  const php = { ...data, sign: cryptomusSign(data, 'pay-key', true) };
  const plain = { ...data, sign: cryptomusSign(data, 'pay-key', false) };
  assert.equal(verifyCryptomusSign(php, 'pay-key'), true);
  assert.equal(verifyCryptomusSign(plain, 'pay-key'), true);
});

test('verifyCryptomusSign rejects a wrong key, a changed field and a missing sign', async () => {
  const { verifyCryptomusSign } = await load();
  const data = { uuid: 'u-1', order_id: 'o-1', status: 'cancel' };
  const signed = { ...data, sign: cryptomusSign(data, 'pay-key', true) };
  assert.equal(verifyCryptomusSign(signed, 'other-key'), false);
  assert.equal(verifyCryptomusSign({ ...signed, status: 'paid' }, 'pay-key'), false);
  assert.equal(verifyCryptomusSign(data, 'pay-key'), false);
  assert.equal(verifyCryptomusSign(signed, ''), false);
});

test('normalizeCryptoCloudUuid adds the INV- prefix once', async () => {
  const { normalizeCryptoCloudUuid } = await load();
  assert.equal(normalizeCryptoCloudUuid('89UX09KA'), 'INV-89UX09KA');
  assert.equal(normalizeCryptoCloudUuid('INV-89UX09KA'), 'INV-89UX09KA');
  assert.equal(normalizeCryptoCloudUuid('inv-89ux09ka'), 'INV-89ux09ka');
  assert.equal(normalizeCryptoCloudUuid(''), '');
  assert.equal(normalizeCryptoCloudUuid(null), '');
});

test('cryptoCloudPaymentConfirmed needs a paid invoice that belongs to our row', async () => {
  const { cryptoCloudPaymentConfirmed } = await load();
  const base = {
    invoiceId: 'our-uuid',
    providerInvoiceId: 'INV-ABC123',
    postbackUuid: 'ABC123',
    info: { uuid: 'INV-ABC123', status: 'paid', orderId: 'our-uuid' },
  };
  assert.equal(cryptoCloudPaymentConfirmed(base), true);
  assert.equal(cryptoCloudPaymentConfirmed({ ...base, info: { ...base.info, status: 'overpaid' } }), true);
  assert.equal(cryptoCloudPaymentConfirmed({ ...base, info: { ...base.info, status: 'created' } }), false);
  assert.equal(cryptoCloudPaymentConfirmed({ ...base, info: { ...base.info, status: 'partial' } }), false);
  assert.equal(cryptoCloudPaymentConfirmed({ ...base, postbackUuid: 'OTHER' }), false);
  assert.equal(cryptoCloudPaymentConfirmed({ ...base, providerInvoiceId: 'INV-SOMEONE-ELSE' }), false);
  assert.equal(cryptoCloudPaymentConfirmed({ ...base, providerInvoiceId: null }), true);
  assert.equal(
    cryptoCloudPaymentConfirmed({ ...base, providerInvoiceId: null, info: { ...base.info, orderId: null } }),
    false
  );
});

test('parsePostbackBody reads JSON and urlencoded forms', async () => {
  const { parsePostbackBody } = await load();
  assert.deepEqual(parsePostbackBody('{"status":"success","token":"t"}', 'application/json'), {
    status: 'success',
    token: 't',
  });
  assert.deepEqual(parsePostbackBody('status=success&token=a.b.c', 'application/x-www-form-urlencoded'), {
    status: 'success',
    token: 'a.b.c',
  });
  assert.deepEqual(parsePostbackBody('status=success', ''), { status: 'success' });
  assert.equal(parsePostbackBody('[1,2]', 'application/json'), null);
  assert.equal(parsePostbackBody('garbage', ''), null);
});
