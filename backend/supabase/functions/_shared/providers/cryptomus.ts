// Cryptomus payment provider client (used by both create-invoice and webhook).
//
// Docs: https://doc.cryptomus.com/
//
// Authentication scheme:
//   sign = md5( base64( JSON(body) ) + API_KEY )
// The same scheme is used to verify webhooks (see _shared/verify.ts).
//
// MD5 is intentionally used (provider mandate). Web Crypto API does not
// expose MD5, so we use Node's `crypto` (provided by Deno's compat layer
// in Supabase Edge Functions). Base64 uses the built-in `btoa()`.

import { createHash } from "node:crypto";
import { verifyCryptomusSign } from "../verify.ts";

const CRYPTOMUS_API = "https://api.cryptomus.com/v1/payment";

const utf8ToBase64 = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

export interface CryptomusCreateArgs {
  merchant: string;
  apiKey: string;
  orderId: string;
  amount: string; // e.g. "9.99"
  currency: string; // "EUR" | "USD" | "RUB"
  callbackUrl: string;
  returnUrl: string;
  successUrl?: string;
  network?: string; // optional, e.g. "tron" for USDT-TRC20
  toCurrency?: string; // settlement currency, e.g. "USDT"
}

export interface CryptomusInvoice {
  uuid: string;
  url: string;
  raw: unknown;
}

const md5Hex = (input: string): string => createHash("md5").update(input, "utf8").digest("hex");

export const cryptomusSign = async (
  bodyJson: string,
  apiKey: string,
): Promise<string> => {
  const b64 = utf8ToBase64(bodyJson);
  return md5Hex(b64 + apiKey);
};

export const createCryptomusInvoice = async (
  args: CryptomusCreateArgs,
): Promise<CryptomusInvoice> => {
  const body: Record<string, unknown> = {
    amount: args.amount,
    currency: args.currency,
    order_id: args.orderId,
    url_callback: args.callbackUrl,
    url_return: args.returnUrl,
    url_success: args.successUrl ?? args.returnUrl,
    lifetime: 1800,
  };
  if (args.network) body.network = args.network;
  if (args.toCurrency) body.to_currency = args.toCurrency;

  const json = JSON.stringify(body);
  const sign = await cryptomusSign(json, args.apiKey);

  const res = await fetch(CRYPTOMUS_API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "merchant": args.merchant,
      "sign": sign,
    },
    body: json,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload?.state !== 0) {
    throw new Error(`cryptomus create failed: HTTP ${res.status}`);
  }

  return {
    uuid: payload.result.uuid,
    url: payload.result.url,
    raw: payload,
  };
};

// ----- webhook verification ----------------------------------------------
export const verifyCryptomusWebhook = async (
  body: Record<string, unknown>,
  apiKey: string,
): Promise<boolean> => verifyCryptomusSign(body, apiKey);

export interface CryptomusWebhookSummary {
  uuid: string;
  orderId: string;
  status: string; // "paid" | "paid_over" | "fail" | "cancel" | "wrong_amount" | ...
  amount?: string;
  currency?: string;
  payerAmount?: string;
  payerCurrency?: string;
  isFinalSuccess: boolean;
  isFinalFailure: boolean;
}

export const summarizeCryptomusWebhook = (
  body: Record<string, unknown>,
): CryptomusWebhookSummary => {
  const status = String(body.status ?? "");
  const notFinal = body.is_final === false || body.is_final === "false";
  const isFinalSuccess = !notFinal && ["paid", "paid_over"].includes(status);
  const isFinalFailure = ["fail", "cancel", "wrong_amount", "system_fail"].includes(status);
  return {
    uuid: String(body.uuid ?? ""),
    orderId: String(body.order_id ?? ""),
    status,
    amount: body.amount as string | undefined,
    currency: body.currency as string | undefined,
    payerAmount: body.payer_amount as string | undefined,
    payerCurrency: body.payer_currency as string | undefined,
    isFinalSuccess,
    isFinalFailure,
  };
};
