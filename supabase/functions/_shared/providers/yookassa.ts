// YooKassa payment provider client.
// Docs: https://yookassa.ru/developers/api
//
// Auth: HTTP Basic (shopId:secretKey) on every request.
// Create payment → confirmation.confirmation_url → redirect user.
// Webhooks: POST with event = "payment.succeeded" | "payment.canceled".
// Webhook verification: re-fetch the payment via GET /payments/{id} to confirm
// it's real and the status matches what the webhook claimed.

const YOOKASSA_API = "https://api.yookassa.ru/v2";

const basicAuth = (shopId: string, secretKey: string): string =>
  btoa(`${shopId}:${secretKey}`);

// ---- createYooKassaPayment ------------------------------------------------

export interface YooKassaCreateArgs {
  shopId: string;
  secretKey: string;
  orderId: string; // our invoice UUID — stored in metadata.invoice_id
  amount: number; // display amount in roubles (e.g. 100.00)
  description?: string;
  returnUrl: string; // where to redirect after payment
}

export interface YooKassaPayment {
  id: string; // YooKassa payment UUID
  status: string; // "pending" | "waiting_for_capture" | "succeeded" | "canceled"
  confirmationUrl: string;
  raw: unknown;
}

export const createYooKassaPayment = async (
  args: YooKassaCreateArgs,
): Promise<YooKassaPayment> => {
  const idempotenceKey = crypto.randomUUID();

  const body = {
    amount: {
      value: args.amount.toFixed(2),
      currency: "RUB",
    },
    confirmation: {
      type: "redirect",
      return_url: args.returnUrl,
    },
    description: args.description ?? "Unbroken Chain balance top-up",
    metadata: {
      invoice_id: args.orderId,
    },
    capture: true,
  };

  const res = await fetch(`${YOOKASSA_API}/payments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Basic ${basicAuth(args.shopId, args.secretKey)}`,
      "Idempotence-Key": idempotenceKey,
    },
    body: JSON.stringify(body),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`yookassa create failed: HTTP ${res.status}`);
  }

  return {
    id: String(payload.id ?? ""),
    status: String(payload.status ?? ""),
    confirmationUrl: String(payload.confirmation?.confirmation_url ?? ""),
    raw: payload,
  };
};

// ---- fetchYooKassaPayment (re-verify webhook) ----------------------------

export interface YooKassaPaymentFull {
  id: string;
  status: string;
  metadata: Record<string, string>;
  amountValue: string;
  currency: string;
  raw: unknown;
}

export const fetchYooKassaPayment = async (
  shopId: string,
  secretKey: string,
  paymentId: string,
): Promise<YooKassaPaymentFull> => {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(paymentId)) throw new Error("yookassa_bad_payment_id");
  const res = await fetch(`${YOOKASSA_API}/payments/${paymentId}`, {
    headers: {
      "Authorization": `Basic ${basicAuth(shopId, secretKey)}`,
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`yookassa fetch failed: HTTP ${res.status}`);
  }
  const amount = (payload.amount ?? {}) as Record<string, string>;
  return {
    id: String(payload.id ?? ""),
    status: String(payload.status ?? ""),
    metadata: (payload.metadata ?? {}) as Record<string, string>,
    amountValue: amount.value ?? "0",
    currency: amount.currency ?? "RUB",
    raw: payload,
  };
};

// ---- Webhook summary -----------------------------------------------------

export interface YooKassaWebhookSummary {
  paymentId: string;
  orderId: string; // metadata.invoice_id (our invoice UUID)
  eventStatus: string; // what the webhook claims
  amountValue: string;
  currency: string;
  isFinalSuccess: boolean;
  isFinalFailure: boolean;
}

export const summarizeYooKassaWebhook = (
  // deno-lint-ignore no-explicit-any
  body: Record<string, any>,
): YooKassaWebhookSummary => {
  const obj = (body.object ?? {}) as Record<string, unknown>;
  const amount = (obj.amount ?? {}) as Record<string, string>;
  const metadata = (obj.metadata ?? {}) as Record<string, string>;
  const status = String(obj.status ?? "");

  return {
    paymentId: String(obj.id ?? ""),
    orderId: metadata.invoice_id ?? "",
    eventStatus: status,
    amountValue: amount.value ?? "0",
    currency: amount.currency ?? "RUB",
    isFinalSuccess: status === "succeeded",
    isFinalFailure: status === "canceled",
  };
};
