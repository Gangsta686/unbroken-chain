// Edge Function: create-invoice
// Version 6 (2026-12-05): no internal error details in responses, region validation,
// logged attach/update failures, empty-RPC-result guard.
// Version 7: no invoice without a trustworthy exchange rate (fx_unavailable, 503).
//
// POST /functions/v1/create-invoice
//   Authorization: Bearer <user JWT>
//   Body: { amount: number, currency: "RUB"|"EUR"|"USD", region?: "ru"|"eu"|"global" }
//
// Selects the right provider (CryptoCloud for RU, Cryptomus for EU/global),
// converts the displayed amount into roubles for the in-app balance,
// creates a row in payment_invoices via SECURITY DEFINER RPC, calls the
// provider, attaches provider_invoice_id + pay_url and returns them to
// the client.
//
// Deploy (from the backend/ folder):  supabase functions deploy create-invoice

// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { createCryptomusInvoice } from "../_shared/providers/cryptomus.ts";
import { createCryptoCloudInvoice } from "../_shared/providers/cryptocloud.ts";
import { convertToRub } from "../_shared/fx.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...cors, ...(init.headers ?? {}) },
  });

interface CreateBody {
  amount: number;
  currency?: string;
  region?: "ru" | "eu" | "global";
}

const env = (k: string) => Deno.env.get(k) ?? "";

const pickProvider = (region: string) => region === "ru" ? "cryptocloud" : "cryptomus";

const minorFromMajor = (n: number) => Math.round(n * 100);

// Error details go to the function log (console.error) and the invoice row
// only; the client gets nothing but the error code.
const MAX_ERROR_MESSAGE_LENGTH = 500;

const errorMessage = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).slice(0, MAX_ERROR_MESSAGE_LENGTH);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, { status: 405 });

  const SUPABASE_URL = env("SUPABASE_URL");
  const SERVICE_ROLE = env("SUPABASE_SERVICE_ROLE_KEY");
  const ANON_KEY = env("SUPABASE_ANON_KEY");

  if (!SUPABASE_URL || !SERVICE_ROLE) {
    return json({ error: "server_misconfigured" }, { status: 500 });
  }

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.toLowerCase().startsWith("bearer ")) {
    return json({ error: "missing_bearer" }, { status: 401 });
  }

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return json({ error: "unauthorized" }, { status: 401 });
  }
  const user = userData.user;

  let body: CreateBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, { status: 400 });
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 1 || amount > 1_000_000) {
    return json({ error: "amount_out_of_range" }, { status: 400 });
  }

  const currency = (body.currency ?? "RUB").toUpperCase();
  if (!["RUB", "EUR", "USD"].includes(currency)) {
    return json({ error: "unsupported_currency" }, { status: 400 });
  }

  const region = body.region ?? (currency === "RUB" ? "ru" : "eu");
  if (!["ru", "eu", "global"].includes(region)) {
    return json({ error: "unsupported_region" }, { status: 400 });
  }
  const provider = pickProvider(region);

  // No trustworthy exchange rate: create no invoice rather than credit a wrong balance.
  let rubAmount: number;
  let rate: number;
  try {
    ({ amount: rubAmount, rate } = await convertToRub(amount, currency));
  } catch (e) {
    console.error("exchange rate unavailable", { currency, message: errorMessage(e) });
    return json({ error: "fx_unavailable" }, { status: 503 });
  }
  const balanceMinor = Math.floor(rubAmount * 100);

  if (balanceMinor < 100) {
    return json({ error: "amount_too_small" }, { status: 400 });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false },
  });

  const { data: invoice, error: rpcErr } = await admin.rpc("create_invoice_record", {
    p_user_id: user.id,
    p_provider: provider,
    p_region: region,
    p_source_currency: currency,
    p_source_amount_minor: minorFromMajor(amount),
    p_balance_amount_minor: balanceMinor,
    p_fx_rate: Number(rate.toFixed(8)),
    p_target_currency: "USDT",
    p_raw_request: { provider, region, currency, amount } as any,
  });

  const invoiceRow = Array.isArray(invoice) ? invoice[0] : invoice;
  if (rpcErr || !invoiceRow) {
    console.error("create_invoice_record failed", {
      code: rpcErr?.code ?? "no_row",
      message: rpcErr ? errorMessage(rpcErr.message) : "rpc returned no invoice",
    });
    return json({ error: "db_insert_failed" }, { status: 500 });
  }

  const orderId = String(invoiceRow.id);
  const callbackBase = env("PAYMENTS_WEBHOOK_BASE") ||
    `${SUPABASE_URL}/functions/v1/payments-webhook`;
  const returnUrl = env("PAYMENTS_RETURN_URL") || "bellum://topup-return";

  try {
    let providerInvoiceId = "";
    let payUrl = "";

    if (provider === "cryptomus") {
      const inv = await createCryptomusInvoice({
        merchant: env("CRYPTOMUS_MERCHANT"),
        apiKey: env("CRYPTOMUS_API_KEY"),
        orderId,
        amount: amount.toFixed(2),
        currency,
        callbackUrl: `${callbackBase}/cryptomus`,
        returnUrl,
        toCurrency: "USDT",
      });
      providerInvoiceId = inv.uuid;
      payUrl = inv.url;
    } else {
      const inv = await createCryptoCloudInvoice({
        apiKey: env("CRYPTOCLOUD_API_KEY"),
        shopId: env("CRYPTOCLOUD_SHOP_ID"),
        orderId,
        amount,
        currency,
        callbackUrl: `${callbackBase}/cryptocloud`,
      });
      providerInvoiceId = inv.uuid;
      payUrl = inv.url;
    }

    const { error: attachErr } = await admin.rpc("attach_provider_invoice", {
      p_invoice_id: invoiceRow.id,
      p_provider_invoice_id: providerInvoiceId,
      p_pay_url: payUrl,
    });
    if (attachErr) {
      // The provider invoice exists, so the user can still pay: the webhook finds it by order_id.
      console.error("attach_provider_invoice failed", {
        invoice: invoiceRow.id,
        code: attachErr.code,
        message: errorMessage(attachErr.message),
      });
    }

    return json({
      invoice_id: invoiceRow.id,
      provider,
      region,
      pay_url: payUrl,
      source_currency: currency,
      source_amount: amount,
      balance_amount_rub: balanceMinor / 100,
      fx_rate: rate,
      expires_at: invoiceRow.expires_at,
    });
  } catch (e) {
    const message = errorMessage(e);
    console.error("provider invoice failed", { invoice: invoiceRow.id, provider, message });
    const { error: markErr } = await admin
      .from("payment_invoices")
      .update({ status: "failed", raw_callback: { error: "provider_failed", message } as any })
      .eq("id", invoiceRow.id);
    if (markErr) {
      console.error("marking invoice failed did not work", { invoice: invoiceRow.id, message: errorMessage(markErr.message) });
    }
    return json({ error: "provider_failed" }, { status: 502 });
  }
});
