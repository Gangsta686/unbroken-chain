// Webhook authenticity helpers shared by payments-webhook.
// Pure functions: Web Crypto for HMAC, node:crypto only for the MD5 that Cryptomus mandates.
// Runs in Supabase Edge (Deno) and in Node (unit tests in tests/webhookVerify.test.js).

import { createHash } from "node:crypto";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Compares two strings without an early exit on the first different byte. */
export const timingSafeEqual = (a: unknown, b: unknown): boolean => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
};

const base64UrlToBytes = (s: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  try {
    const bin = atob(b64);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const parseJsonObject = (bytes: Uint8Array | null): Record<string, unknown> | null => {
  if (!bytes) return null;
  try {
    const value = JSON.parse(decoder.decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
};

export interface JwtCheck {
  ok: boolean;
  reason?: "no_secret" | "no_token" | "malformed" | "bad_alg" | "bad_signature" | "expired";
  payload?: Record<string, unknown>;
}

const MAX_TOKEN_LENGTH = 4096;

/**
 * Verifies an HS256 JWT (CryptoCloud postback `token`, signed with the project SECRET KEY).
 * Rejects a missing token: never fail open.
 */
export const verifyHs256Jwt = async (
  token: unknown,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
  leewaySec = 60,
): Promise<JwtCheck> => {
  if (!secret) return { ok: false, reason: "no_secret" };
  if (typeof token !== "string" || token === "" || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "no_token" };
  }
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [h, p, s] = parts;
  const header = parseJsonObject(base64UrlToBytes(h));
  const payload = parseJsonObject(base64UrlToBytes(p));
  if (!header || !payload || !base64UrlToBytes(s)) return { ok: false, reason: "malformed" };
  if (header.alg !== "HS256") return { ok: false, reason: "bad_alg" };

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${h}.${p}`)));
  if (!timingSafeEqual(bytesToBase64Url(sig), s)) return { ok: false, reason: "bad_signature" };
  if (typeof payload.exp === "number" && payload.exp + leewaySec < nowSec) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, payload };
};

const utf8ToBase64 = (s: string): string => {
  let bin = "";
  for (const b of encoder.encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
};

const md5Hex = (input: string): string => createHash("md5").update(input, "utf8").digest("hex");

/**
 * Cryptomus: sign = md5(base64(json(body without sign)) + API key).
 * Cryptomus builds the JSON with PHP, which writes "/" as "\/", so both spellings are tried.
 */
export const cryptomusSignCandidates = (body: Record<string, unknown>, apiKey: string): string[] => {
  const { sign: _drop, ...rest } = body;
  const plain = JSON.stringify(rest);
  const phpStyle = plain.replace(/\//g, "\\/");
  return Array.from(new Set([plain, phpStyle])).map((json) => md5Hex(utf8ToBase64(json) + apiKey));
};

export const verifyCryptomusSign = (body: Record<string, unknown>, apiKey: string): boolean => {
  if (!apiKey || typeof body?.sign !== "string") return false;
  const sent = body.sign.toLowerCase();
  let ok = false;
  for (const candidate of cryptomusSignCandidates(body, apiKey)) {
    if (timingSafeEqual(candidate, sent)) ok = true;
  }
  return ok;
};

/** CryptoCloud invoice ids come as "INV-XXXX" or "XXXX"; compare them in one form. */
export const normalizeCryptoCloudUuid = (id: unknown): string => {
  const s = String(id ?? "").trim();
  if (!s) return "";
  return /^inv-/i.test(s) ? `INV-${s.slice(4)}` : `INV-${s}`;
};

const sameUuid = (a: unknown, b: unknown): boolean => {
  const x = normalizeCryptoCloudUuid(a);
  return x !== "" && x.toUpperCase() === normalizeCryptoCloudUuid(b).toUpperCase();
};

export interface CryptoCloudInvoiceInfo {
  uuid: string;
  status: string;
  orderId: string | null;
}

/**
 * Credit only when the provider's own API says the invoice is paid, and that
 * provider invoice really belongs to our invoice row.
 */
export const cryptoCloudPaymentConfirmed = (args: {
  invoiceId: string;
  providerInvoiceId: string | null;
  postbackUuid: string;
  info: CryptoCloudInvoiceInfo;
}): boolean => {
  const { info } = args;
  if (info.status !== "paid" && info.status !== "overpaid") return false;
  if (!sameUuid(info.uuid, args.postbackUuid)) return false;
  if (args.providerInvoiceId) return sameUuid(args.providerInvoiceId, info.uuid);
  return info.orderId !== null && info.orderId === args.invoiceId;
};

/** CryptoCloud may send JSON or a urlencoded form, depending on project settings. */
export const parsePostbackBody = (raw: string, contentType: string): Record<string, unknown> | null => {
  const asForm = () => Object.fromEntries(new URLSearchParams(raw));
  if (contentType.toLowerCase().includes("application/x-www-form-urlencoded")) return asForm();
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return raw.includes("=") ? asForm() : null;
  }
};
