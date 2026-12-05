// Converts a source currency amount into roubles (the in-app balance unit).
//
// Rates come from open.er-api.com with a 5-minute cache. While the service is down,
// a cached rate up to 1 hour old is still used. Older, missing or implausible rates
// are refused with FxUnavailableError: a guessed rate would credit a wrong balance,
// so the invoice is better not created at all. (create-invoice rounds the balance down.)

export class FxUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FxUnavailableError";
  }
}

interface RateCache {
  ts: number;
  ratesToRub: Record<string, number>;
}

const FRESH_MS = 5 * 60 * 1000;
const MAX_STALE_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8_000;
const RATES_URL = "https://open.er-api.com/v6/latest/RUB";

// Roubles per 1 unit that a working rate source can plausibly return; outside this
// range the answer is broken (wrong base, decimal shift), not a real exchange rate.
const PLAUSIBLE_RUB_PER_UNIT: Record<string, [number, number]> = {
  USD: [20, 500],
  EUR: [20, 500],
};

let cache: RateCache | null = null;

const isPlausible = (ccy: string, rubPerUnit: number): boolean => {
  if (!Number.isFinite(rubPerUnit) || rubPerUnit <= 0) return false;
  const range = PLAUSIBLE_RUB_PER_UNIT[ccy];
  return !range || (rubPerUnit >= range[0] && rubPerUnit <= range[1]);
};

const fetchOpenRates = async (): Promise<Record<string, number>> => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
  try {
    const r = await fetch(RATES_URL, { signal: ac.signal });
    const j = await r.json().catch(() => null);
    if (!j || j.result !== "success" || !j.rates || typeof j.rates !== "object") {
      throw new Error("openerapi_bad_answer");
    }
    // j.rates[CCY] = how much CCY you get for 1 RUB; we need RUB per 1 CCY.
    const out: Record<string, number> = { RUB: 1 };
    for (const [ccy, perRub] of Object.entries(j.rates)) {
      if (typeof perRub !== "number" || perRub <= 0) continue;
      const rubPerUnit = 1 / perRub;
      if (isPlausible(ccy, rubPerUnit)) out[ccy] = rubPerUnit;
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
};

/** Roubles per 1 unit of `currency`. Throws FxUnavailableError when no trustworthy rate exists. */
export const getRateToRub = async (currency: string, now: number = Date.now()): Promise<number> => {
  const ccy = currency.toUpperCase();
  if (ccy === "RUB") return 1;

  if (cache && now - cache.ts < FRESH_MS && cache.ratesToRub[ccy]) {
    return cache.ratesToRub[ccy];
  }

  let fetchError = "";
  try {
    cache = { ts: now, ratesToRub: await fetchOpenRates() };
  } catch (e) {
    fetchError = e instanceof Error ? e.message : String(e);
  }

  const rate = cache?.ratesToRub[ccy];
  if (cache && rate && now - cache.ts < MAX_STALE_MS) return rate;
  throw new FxUnavailableError(`fx_unavailable:${ccy}${fetchError ? `:${fetchError}` : ""}`);
};

export const convertToRub = async (
  amount: number,
  currency: string,
  now: number = Date.now(),
): Promise<{ amount: number; rate: number }> => {
  const rate = await getRateToRub(currency, now);
  return { amount: amount * rate, rate };
};
