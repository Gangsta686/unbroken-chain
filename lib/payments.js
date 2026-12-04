'use strict';

/**
 * Balance top-up through the create-invoice Edge Function.
 * The client never changes the balance: the payments-webhook function credits it
 * after the provider confirms the payment, and the app only polls the invoice status.
 */

const REGIONS = Object.freeze({
  ru: Object.freeze({
    id: 'ru',
    provider: 'cryptocloud',
    currency: 'RUB',
    quickAmounts: Object.freeze([500, 1000, 2000, 5000]),
    min: 100,
    max: 100000,
  }),
  eu: Object.freeze({
    id: 'eu',
    provider: 'cryptomus',
    currency: 'EUR',
    quickAmounts: Object.freeze([5, 10, 20, 50]),
    min: 1,
    max: 1000,
  }),
  global: Object.freeze({
    id: 'global',
    provider: 'cryptomus',
    currency: 'USD',
    quickAmounts: Object.freeze([5, 10, 20, 50]),
    min: 1,
    max: 1000,
  }),
});

const CIS_REGION_CODES = new Set(['RU', 'BY', 'KZ', 'AM', 'KG', 'UZ', 'TJ', 'AZ', 'MD']);
const EUROPE_REGION_CODES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO',
  'CH', 'GB', 'RS', 'ME', 'AL', 'MK', 'GE',
]);

const FINAL_STATUSES = new Set(['paid', 'failed', 'expired', 'cancelled']);
const DEFAULT_POLL_INTERVAL_MS = 4000;
const DEFAULT_POLL_TIMEOUT_MS = 15 * 60 * 1000;

function regionFromLocale({ regionCode, currencyCode } = {}) {
  const region = String(regionCode ?? '').toUpperCase();
  const currency = String(currencyCode ?? '').toUpperCase();
  if (CIS_REGION_CODES.has(region) || currency === 'RUB') return 'ru';
  if (EUROPE_REGION_CODES.has(region) || currency === 'EUR') return 'eu';
  return 'global';
}

function detectDeviceRegion() {
  try {
    const Localization = require('expo-localization');
    const [locale] = Localization.getLocales?.() ?? [];
    return regionFromLocale({ regionCode: locale?.regionCode, currencyCode: locale?.currencyCode });
  } catch {
    return 'global';
  }
}

function defaultsForRegion(region) {
  return REGIONS[region] ?? REGIONS.global;
}

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * @param {string|number} input what the user typed
 * @param {'RUB'|'EUR'|'USD'} currency
 * @returns {{ok:true, amount:number} | {ok:false, error:'invalid'|'too_small'|'too_large'}}
 */
function sanitizeAmount(input, currency) {
  const limits = Object.values(REGIONS).find((r) => r.currency === currency) ?? REGIONS.global;
  const text = String(input ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (!AMOUNT_PATTERN.test(text)) return { ok: false, error: 'invalid' };
  const amount = currency === 'RUB' ? Math.round(Number(text)) : Math.round(Number(text) * 100) / 100;
  if (amount < limits.min) return { ok: false, error: 'too_small' };
  if (amount > limits.max) return { ok: false, error: 'too_large' };
  return { ok: true, amount };
}

const groupThousands = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** '1 250 ₽', '€10.50', '$5' — no Intl, so it looks the same on every device. */
function formatAmount(amount, currency) {
  const value = Number(amount) || 0;
  const negative = value < 0;
  const abs = Math.abs(value);
  const whole = Number.isInteger(abs);
  const [intPart, frac] = (whole ? String(abs) : abs.toFixed(2)).split('.');
  const sign = negative ? '−' : '';
  if (currency === 'RUB') {
    return `${sign}${groupThousands(intPart)}${frac ? `,${frac}` : ''} ₽`;
  }
  const symbol = currency === 'EUR' ? '€' : '$';
  return `${sign}${symbol}${groupThousands(intPart)}${frac ? `.${frac}` : ''}`;
}

class PaymentError extends Error {
  constructor(code, cause) {
    super(code);
    this.name = 'PaymentError';
    this.code = code;
    this.cause = cause;
  }
}

async function readFunctionErrorCode(error) {
  try {
    const body = await error?.context?.json?.();
    if (body && typeof body.error === 'string') return body.error;
  } catch {
    // body was not JSON; fall through to the generic code
  }
  return 'invoice_failed';
}

const isHttpsUrl = (url) => typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url);

/**
 * @param {{supabase:object, amount:number, currency:string, region:string}} args
 * @returns {Promise<object>} invoice from create-invoice
 */
async function createInvoice({ supabase, amount, currency, region }) {
  if (!supabase) throw new PaymentError('not_configured');
  const { data, error } = await supabase.functions.invoke('create-invoice', {
    body: { amount, currency, region },
  });
  if (error) throw new PaymentError(await readFunctionErrorCode(error), error);
  if (!data || !data.invoice_id || !isHttpsUrl(data.pay_url)) {
    throw new PaymentError('invoice_malformed');
  }
  return data;
}

/** Reads the invoice through the read-only my_invoices view (RLS: own rows only). */
async function fetchInvoiceStatus({ supabase, invoiceId }) {
  const { data, error } = await supabase
    .from('my_invoices')
    .select('id, status, balance_amount_minor, paid_at, expires_at')
    .eq('id', invoiceId)
    .maybeSingle();
  if (error) throw new PaymentError('status_failed', error);
  return data ?? null;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Polls until the invoice is final, the timeout passes or isCancelled() returns true.
 * @returns {Promise<{status:string, invoice:object|null}>}
 */
async function pollInvoice({
  supabase,
  invoiceId,
  intervalMs = DEFAULT_POLL_INTERVAL_MS,
  timeoutMs = DEFAULT_POLL_TIMEOUT_MS,
  onTick,
  isCancelled = () => false,
  sleep = defaultSleep,
  now = () => Date.now(),
}) {
  const deadline = now() + timeoutMs;
  let invoice = null;
  while (now() < deadline) {
    if (isCancelled()) return { status: 'cancelled', invoice };
    try {
      invoice = await fetchInvoiceStatus({ supabase, invoiceId });
    } catch {
      invoice = invoice ?? null; // a network blip should not stop polling
    }
    if (onTick) onTick(invoice);
    if (invoice && FINAL_STATUSES.has(invoice.status)) return { status: invoice.status, invoice };
    await sleep(intervalMs);
  }
  return { status: 'timeout', invoice };
}

module.exports = {
  PaymentError,
  REGIONS,
  createInvoice,
  defaultsForRegion,
  detectDeviceRegion,
  fetchInvoiceStatus,
  formatAmount,
  isHttpsUrl,
  pollInvoice,
  regionFromLocale,
  sanitizeAmount,
};
