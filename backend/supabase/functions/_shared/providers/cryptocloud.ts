// CryptoCloud payment provider client.
//
// Docs: https://docs.cryptocloud.plus (now served from docs.trybit.com)
//
// Auth: "Authorization: Token <API key>".
// Postbacks carry a JWT `token` (HS256, project SECRET KEY). The token does not
// cover the body fields, so the webhook also re-reads the invoice from the API
// before crediting (see fetchCryptoCloudInvoice and _shared/verify.ts).

import { normalizeCryptoCloudUuid, type CryptoCloudInvoiceInfo } from "../verify.ts";

const CRYPTOCLOUD_CREATE_API = "https://api.cryptocloud.plus/v2/invoice/create";
// The docs moved to the trybit host; try the original host first, then the new one.
const CRYPTOCLOUD_INFO_APIS = [
  "https://api.cryptocloud.plus/v2/invoice/merchant/info",
  "https://api.trybit.com/v2/invoice/merchant/info",
];
const REQUEST_TIMEOUT_MS = 12_000;

export interface CryptoCloudCreateArgs {
  apiKey: string; // value of the "Authorization: Token <...>" header
  shopId: string;
  orderId: string;
  amount: number;
  currency: string; // "RUB" | "USD" | "EUR"
  email?: string;
  callbackUrl?: string;
  successUrl?: string;
  failUrl?: string;
}

export interface CryptoCloudInvoice {
  uuid: string;
  url: string;
  raw: unknown;
}

const stripTokenPrefix = (key: string) => (key.startsWith("Token ") ? key.slice(6) : key);

const postJson = async (url: string, apiKey: string, body: unknown): Promise<Response> => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Token ${stripTokenPrefix(apiKey)}`,
      },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
  } finally {
    clearTimeout(timer);
  }
};

export const createCryptoCloudInvoice = async (
  args: CryptoCloudCreateArgs,
): Promise<CryptoCloudInvoice> => {
  if (!args.apiKey) throw new Error("cryptocloud_api_key_missing");
  if (!args.shopId) throw new Error("cryptocloud_shop_id_missing");

  const body: Record<string, unknown> = {
    shop_id: args.shopId,
    amount: args.amount,
    currency: args.currency,
    order_id: args.orderId,
  };
  if (args.email) body.email = args.email;
  if (args.callbackUrl) body.add_fields = { url_callback: args.callbackUrl };

  let res: Response;
  try {
    res = await postJson(CRYPTOCLOUD_CREATE_API, args.apiKey, body);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("cryptocloud_timeout");
    throw new Error(`cryptocloud_fetch_failed: ${String(e)}`);
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload?.status !== "success") {
    throw new Error(`cryptocloud_create_failed: HTTP ${res.status}`);
  }

  return {
    uuid: payload.result?.uuid ?? payload.result?.invoice_id,
    url: payload.result?.link,
    raw: payload,
  };
};

/** Reads one invoice from the provider API: the source of truth for "paid". */
export const fetchCryptoCloudInvoice = async (
  apiKey: string,
  uuid: string,
): Promise<CryptoCloudInvoiceInfo> => {
  const wanted = normalizeCryptoCloudUuid(uuid);
  if (!apiKey || !wanted) throw new Error("cryptocloud_info_bad_args");
  let lastError = "no_response";
  for (const url of CRYPTOCLOUD_INFO_APIS) {
    try {
      const res = await postJson(url, apiKey, { uuids: [wanted] });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.status !== "success" || !Array.isArray(payload.result)) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
      // deno-lint-ignore no-explicit-any
      const item = payload.result.find((r: any) =>
        normalizeCryptoCloudUuid(r?.uuid).toUpperCase() === wanted.toUpperCase()
      );
      if (!item) {
        lastError = "invoice_not_in_result";
        continue;
      }
      const orderId = item.order_id && item.order_id !== "None" ? String(item.order_id) : null;
      return {
        uuid: normalizeCryptoCloudUuid(item.uuid),
        status: String(item.status ?? "").toLowerCase(),
        orderId,
      };
    } catch (e) {
      lastError = (e as Error).name === "AbortError" ? "timeout" : String(e);
    }
  }
  throw new Error(`cryptocloud_info_failed: ${lastError}`);
};

export interface CryptoCloudWebhookSummary {
  uuid: string;
  orderId: string;
  status: string; // "success" | "fail" | "cancel" | ...
  amountCrypto?: string;
  cryptoCurrency?: string;
  isFinalSuccess: boolean;
  isFinalFailure: boolean;
}

export const summarizeCryptoCloudWebhook = (
  body: Record<string, unknown>,
): CryptoCloudWebhookSummary => {
  const status = String(body.status ?? "").toLowerCase();
  const isFinalSuccess = ["success", "paid"].includes(status);
  const isFinalFailure = ["fail", "cancel", "expired"].includes(status);
  return {
    uuid: String(body.invoice_id ?? body.uuid ?? ""),
    orderId: String(body.order_id ?? ""),
    status,
    amountCrypto: body.amount_crypto as string | undefined,
    cryptoCurrency: body.currency as string | undefined,
    isFinalSuccess,
    isFinalFailure,
  };
};
