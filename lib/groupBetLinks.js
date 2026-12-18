'use strict';

/**
 * Invite links of group bets.
 *
 * - The link people share is a web page: INVITE_BASE_URL?c=<CODE> (pages/join/index.html in this
 *   repository). It shows the code and opens the app through the app's scheme.
 * - The app opens on bellum://group/<CODE> and shows the Groups tab with the join sheet.
 */

const { normalizeInviteCode } = require('./groupBetUtils');

/** The page that opens an invite (hosted on GitHub Pages from pages/). */
const INVITE_BASE_URL = 'https://gangsta686.github.io/unbroken-chain/join/';
const APP_SCHEME = 'bellum';
/** Invite codes: 6 characters without the look-alikes I, L, O, 0 and 1 (as the server makes them). */
const INVITE_CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;

const isInviteCode = (code) => typeof code === 'string' && INVITE_CODE_RE.test(code);

// Host and path of the invite page, e.g. "gangsta686.github.io" and "/unbroken-chain/join".
const [, INVITE_HOST, INVITE_PATH] = /^https:\/\/([^/]+)(\/[^?#]*?)\/?$/.exec(INVITE_BASE_URL);

/** The web link to share: https://…/join/?c=K7M2QX */
function inviteUrl(code) {
  return `${INVITE_BASE_URL}?c=${encodeURIComponent(normalizeInviteCode(code))}`;
}

/** The link that opens the app itself: bellum://group/K7M2QX */
function appInviteUrl(code) {
  return `${APP_SCHEME}://group/${encodeURIComponent(normalizeInviteCode(code))}`;
}

const cleanCode = (value) => {
  let text = String(value ?? '');
  try {
    text = decodeURIComponent(text);
  } catch {
    // keep it as it is; the check below decides
  }
  const code = normalizeInviteCode(text);
  return isInviteCode(code) ? code : null;
};

/**
 * Reads a link that should open a group: bellum://group/<CODE> (also bellum:///group/<CODE> and the
 * Expo Go form exp://…/--/group/<CODE>), or the invite page INVITE_BASE_URL?c=<CODE> (https, that
 * host and path only).
 * @returns {{code: string|null}|null} null when the link is not about groups; code null when it is
 *   a group link with a wrong or missing code
 */
function parseGroupLink(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 2048) return null;
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^?#]*)(\?[^#]*)?/i.exec(url.trim());
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const rest = match[2];
  const query = new URLSearchParams(match[3] ? match[3].slice(1) : '');

  if (scheme === 'https') {
    const host = rest.replace(/\/.*$/, '').toLowerCase();
    const path = rest.slice(host.length).replace(/\/$/, '');
    if (host !== INVITE_HOST.toLowerCase() || path !== INVITE_PATH) return null;
    return { code: cleanCode(query.get('c')) };
  }

  // bellum://group/CODE, bellum:///group/CODE, exp://host/--/group/CODE
  const parts = rest.split('/').filter(Boolean);
  const at = parts.findIndex((part) => part.toLowerCase() === 'group');
  if (scheme !== APP_SCHEME && !(scheme === 'exp' && parts.includes('--'))) return null;
  if (at < 0) return null;
  const codePart = parts[at + 1] ?? query.get('c');
  return { code: codePart ? cleanCode(codePart) : null };
}

module.exports = {
  APP_SCHEME,
  INVITE_BASE_URL,
  INVITE_CODE_RE,
  appInviteUrl,
  inviteUrl,
  isInviteCode,
  parseGroupLink,
};
