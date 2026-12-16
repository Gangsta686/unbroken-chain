// Edge Function: payments-webhook
//
// Handles three providers under one HTTP entry point:
//   POST /functions/v1/payments-webhook/cryptomus
//   POST /functions/v1/payments-webhook/cryptocloud
//   POST /functions/v1/payments-webhook/yookassa
//
// Nothing is credited unless the request is proven to come from the provider:
//   cryptomus   — `sign` = md5(base64(json) + API key), compared in constant time.
//   cryptocloud — JWT `token` (HS256, SECRET KEY) is required, AND the invoice is
//                 re-read from the CryptoCloud API, because the token does not
//                 cover the body fields.
//   yookassa    — the payment is re-read from the YooKassa API.
// Then the SECURITY DEFINER RPC `confirm_payment` credits the balance; it is
// idempotent, so a repeated webhook never double-credits.
//
// IMPORTANT: deploy with --no-verify-jwt because providers do not send our JWT.
//   (from the backend/ folder) supabase functions deploy payments-webhook --no-verify-jwt

// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {
  summarizeCryptomusWebhook,
  verifyCryptomusWebhook,
} from "../_shared/providers/cryptomus.ts";
import {
  fetchCryptoCloudInvoice,
  summarizeCryptoCloudWebhook,
} from "../_shared/providers/cryptocloud.ts";
import {
  fetchYooKassaPayment,
  summarizeYooKassaWebhook,
} from "../_shared/providers/yookassa.ts";
import {
  cryptoCloudPaymentConfirmed,
  normalizeCryptoCloudUuid,
  parsePostbackBody,
  verifyHs256Jwt,
} from "../_shared/verify.ts";

const env = (k: string) => Deno.env.get(k) ?? "";

const MAX_BODY_BYTES = 64 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain" } });

/** Reads the body, refusing anything bigger than MAX_BODY_BYTES. */
const readBody = async (req: Request): Promise<string | null> => {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  const raw = await req.text();
  return raw.length > MAX_BODY_BYTES ? null : raw;
};

interface InvoiceRow {
  id: string;
  user_id: string;
  provider: string;
  status: string;
  source_currency: string;
  source_amount_minor: number;
  balance_amount_minor: number;
  provider_invoice_id: string | null;
}

const INVOICE_COLUMNS =
  "id, user_id, provider, status, source_currency, source_amount_minor, balance_amount_minor, provider_invoice_id";

const findInvoice = async (
  admin: any,
  provider: string,
  orderId: string,
  providerInvoiceIds: string[],
): Promise<InvoiceRow | null> => {
  if (UUID_PATTERN.test(orderId)) {
    const { data } = await admin
      .from("payment_invoices")
      .select(INVOICE_COLUMNS)
      .eq("id", orderId)
      .eq("provider", provider)
      .maybeSingle();
    if (data) return data;
  }
  const ids = providerInvoiceIds.filter((id) => id !== "");
  if (ids.length > 0) {
    const { data } = await admin
      .from("payment_invoices")
      .select(INVOICE_COLUMNS)
      .eq("provider", provider)
      .in("provider_invoice_id", ids)
      .limit(1)
      .maybeSingle();
    if (data) return data;
  }
  return null;
};

const confirmPayment = async (
  admin: any,
  invoice: InvoiceRow,
  targetMinor: number | null,
  providerInvoiceId: string | null,
  rawCallback: unknown,
): Promise<boolean> => {
  const { error } = await admin.rpc("confirm_payment", {
    p_invoice_id: invoice.id,
    p_target_amount_minor: targetMinor,
    p_provider_invoice_id: providerInvoiceId,
    p_raw_callback: rawCallback as any,
  });
  if (error) {
    console.error("confirm_payment failed", { invoice: invoice.id, message: error.message });
    return false;
  }
  return true;
};

const markFailed = (admin: any, invoice: InvoiceRow, rawCallback: unknown) =>
  admin
    .from("payment_invoices")
    .update({ status: "failed", raw_callback: rawCallback as any })
    .eq("id", invoice.id)
    .eq("status", "pending");

const storeCallback = (admin: any, invoice: InvoiceRow, rawCallback: unknown) =>
  admin.from("payment_invoices").update({ raw_callback: rawCallback as any }).eq("id", invoice.id);

// ---- Telegram notification (best effort) ---------------------------------

const notifyTelegram = async (admin: any, userId: string, message: string): Promise<void> => {
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) return;
  try {
    const { data } = await admin
      .from("telegram_links")
      .select("telegram_user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (!data?.telegram_user_id) return;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: data.telegram_user_id, text: message, parse_mode: "HTML" }),
    });
  } catch {
    // Notification is best-effort — never fail the webhook because of it.
  }
};

const creditedMessage = (invoice: InvoiceRow) =>
  `✅ Баланс пополнен на ${invoice.balance_amount_minor / 100} ₽`;

// ---- Cryptomus -----------------------------------------------------------

const handleCryptomus = async (req: Request, admin: any): Promise<Response> => {
  const apiKey = env("CRYPTOMUS_API_KEY");
  if (!apiKey) return text("misconfigured", 500);

  const raw = await readBody(req);
  if (raw === null) return text("payload too large", 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("bad json", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return text("bad json", 400);

  if (!(await verifyCryptomusWebhook(body, apiKey))) return text("bad signature", 401);

  const summary = summarizeCryptomusWebhook(body);
  const invoice = await findInvoice(admin, "cryptomus", summary.orderId, [summary.uuid]);
  if (!invoice) return text("invoice not found", 404);

  if (summary.isFinalSuccess) {
    const targetMinor = summary.payerAmount ? Math.round(parseFloat(summary.payerAmount) * 100) : null;
    const ok = await confirmPayment(admin, invoice, targetMinor, summary.uuid || null, body);
    if (!ok) return text("confirm failed", 500);
    await notifyTelegram(admin, invoice.user_id, creditedMessage(invoice));
    return text("ok");
  }
  if (summary.isFinalFailure) {
    await markFailed(admin, invoice, body);
    return text("ok");
  }
  await storeCallback(admin, invoice, body);
  return text("ok");
};

// ---- CryptoCloud ---------------------------------------------------------

const handleCryptoCloud = async (req: Request, admin: any): Promise<Response> => {
  const secret = env("CRYPTOCLOUD_SECRET");
  const apiKey = env("CRYPTOCLOUD_API_KEY");
  if (!secret || !apiKey) return text("misconfigured", 500);

  const raw = await readBody(req);
  if (raw === null) return text("payload too large", 413);
  const body = parsePostbackBody(raw, req.headers.get("content-type") ?? "");
  if (!body) return text("bad body", 400);

  const jwt = await verifyHs256Jwt(body.token, secret);
  if (!jwt.ok) {
    console.warn("cryptocloud postback rejected", { reason: jwt.reason });
    return text("bad signature", 401);
  }

  const summary = summarizeCryptoCloudWebhook(body);
  const providerUuid = normalizeCryptoCloudUuid(summary.uuid);
  const invoice = await findInvoice(admin, "cryptocloud", summary.orderId, [summary.uuid, providerUuid]);
  if (!invoice) return text("invoice not found", 404);

  if (summary.isFinalSuccess) {
    let info;
    try {
      info = await fetchCryptoCloudInvoice(apiKey, providerUuid);
    } catch (e) {
      console.error("cryptocloud re-check failed", { invoice: invoice.id, error: String(e) });
      return text("verify failed", 502); // provider will retry later
    }
    const confirmed = cryptoCloudPaymentConfirmed({
      invoiceId: invoice.id,
      providerInvoiceId: invoice.provider_invoice_id,
      postbackUuid: summary.uuid,
      info,
    });
    if (!confirmed) {
      console.warn("cryptocloud invoice not confirmed", { invoice: invoice.id, status: info.status });
      return text("not paid", 409);
    }
    const targetMinor = summary.amountCrypto ? Math.round(parseFloat(summary.amountCrypto) * 100) : null;
    const ok = await confirmPayment(admin, invoice, targetMinor, info.uuid, body);
    if (!ok) return text("confirm failed", 500);
    await notifyTelegram(admin, invoice.user_id, creditedMessage(invoice));
    return text("ok");
  }
  if (summary.isFinalFailure) {
    await markFailed(admin, invoice, body);
    return text("ok");
  }
  await storeCallback(admin, invoice, body);
  return text("ok");
};

// ---- YooKassa ------------------------------------------------------------
// Verification: re-fetch the payment from the YooKassa API by its id.

const handleYooKassa = async (req: Request, admin: any): Promise<Response> => {
  const shopId = env("YOOKASSA_SHOP_ID");
  const secretKey = env("YOOKASSA_SECRET_KEY");
  if (!shopId || !secretKey) return text("misconfigured", 500);

  const raw = await readBody(req);
  if (raw === null) return text("payload too large", 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("bad json", 400);
  }

  const summary = summarizeYooKassaWebhook(body);
  if (!summary.paymentId) return text("missing payment id", 400);

  let verified;
  try {
    verified = await fetchYooKassaPayment(shopId, secretKey, summary.paymentId);
  } catch (e) {
    console.error("yookassa re-check failed", { error: String(e) });
    return text("verify failed", 502);
  }

  // Only the metadata of the verified payment decides which invoice it pays.
  const orderId = verified.metadata.invoice_id ?? "";
  if (!orderId) return text("missing invoice_id in metadata", 400);

  const invoice = await findInvoice(admin, "yookassa", orderId, [summary.paymentId]);
  if (!invoice) return text("invoice not found", 404);

  if (verified.status === "succeeded") {
    const paidMinor = Math.round(parseFloat(verified.amountValue) * 100);
    const enough = verified.currency === invoice.source_currency && paidMinor >= invoice.source_amount_minor;
    if (!enough) {
      console.warn("yookassa amount mismatch", { invoice: invoice.id });
      return text("amount mismatch", 409);
    }
    const ok = await confirmPayment(admin, invoice, paidMinor, summary.paymentId, body);
    if (!ok) return text("confirm failed", 500);
    await notifyTelegram(admin, invoice.user_id, creditedMessage(invoice));
    return text("ok");
  }
  if (verified.status === "canceled") {
    await markFailed(admin, invoice, body);
    return text("ok");
  }
  await storeCallback(admin, invoice, body);
  return text("ok");
};

// ---- Main ----------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method !== "POST") return text("method", 405);

  const url = new URL(req.url);
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "";

  const SUPABASE_URL = env("SUPABASE_URL");
  const SERVICE_ROLE = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!SUPABASE_URL || !SERVICE_ROLE) return text("server misconfigured", 500);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false },
  });

  try {
    if (last === "cryptomus") return await handleCryptomus(req, admin);
    if (last === "cryptocloud") return await handleCryptoCloud(req, admin);
    if (last === "yookassa") return await handleYooKassa(req, admin);
  } catch (e) {
    console.error("payments-webhook crashed", { provider: last, error: String(e) });
    return text("internal error", 500);
  }
  return text("unknown provider", 404);
});
