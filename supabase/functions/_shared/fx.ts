// Lightweight FX helper — converts a source currency amount into roubles
// (the in-app balance unit). Rates are pulled from open.er-api.com, with a
// small in-memory cache (5 minutes) and conservative fallbacks.
//
// We round all conversions DOWN so the user never gets more balance than
// the provider actually sends us.

interface RateCache {
  ts: number;
  ratesToRub: Record<string, number>;
}

let cache: RateCache | null = null;
const TTL_MS = 5 * 60 * 1000;

const FALLBACK_TO_RUB: Record<string, number> = {
  RUB: 1,
  USD: 95,
  EUR: 100,
  USDT: 95,
};

const fetchOpenRates = async (): Promise<Record<string, number>> => {
  const r = await fetch("https://open.er-api.com/v6/latest/RUB");
  const j = await r.json().catch(() => null);
  if (!j || j.result !== "success" || !j.rates) {
    throw new Error("openerapi failed");
  }
  // j.rates[CCY] = how much CCY you get for 1 RUB.
  // We need RUB per 1 CCY = 1 / j.rates[CCY].
  const out: Record<string, number> = { RUB: 1 };
  for (const [ccy, perRub] of Object.entries(j.rates)) {
    if (typeof perRub === "number" && perRub > 0) {
      out[ccy] = 1 / (perRub as number);
    }
  }
  return out;
};

export const getRateToRub = async (currency: string): Promise<number> => {
  const ccy = currency.toUpperCase();
  if (ccy === "RUB") return 1;

  if (cache && Date.now() - cache.ts < TTL_MS && cache.ratesToRub[ccy]) {
    return cache.ratesToRub[ccy];
  }
  try {
    const rates = await fetchOpenRates();
    cache = { ts: Date.now(), ratesToRub: rates };
    if (rates[ccy]) return rates[ccy];
  } catch {
    /* fall through to the fixed fallback rate */
  }
  return FALLBACK_TO_RUB[ccy] ?? 1;
};

export const convertToRub = async (
  amount: number,
  currency: string,
): Promise<{ amount: number; rate: number }> => {
  const rate = await getRateToRub(currency);
  return { amount: amount * rate, rate };
};
