import { api, sessionStore } from './browser.js';
import { getSettings, logError, setSettings } from './store.js';
import { CLIENT_ID, SCOPES, isConfiguredBuild } from '../config.js';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const SCOPE = SCOPES.join(' ');
const TOKEN_KEY = 'accessToken';

/** Treat a token as expired a minute early so an in-flight request cannot straddle the boundary. */
const EXPIRY_SKEW_MS = 60_000;

const ABOUT_ENDPOINT = 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)';

/** Pauses between silent attempts when the failure looks like the network, not the user. */
const SILENT_RETRY_MS = globalThis.__BOOKMARK_RETRY_MS__ ?? [1000, 3000];

/** Chromium only: Firefox's schema rejects unknown keys. Lets a scripted redirect finish. */
const SILENT_OPTIONS =
  typeof api.runtime.getBrowserInfo === 'function'
    ? {}
    : { abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 8000 };

export class AuthError extends Error {
  constructor(message, { needsInteraction = false, transient = false } = {}) {
    super(message);
    this.name = 'AuthError';
    this.needsInteraction = needsInteraction;
    this.transient = transient;
  }
}

/**
 * Chromium's redirect URL is `https://<extension-id>.chromiumapp.org/`, which Google
 * accepts because Google owns that domain. Firefox's is `https://<hash>.extensions.allizom.org/`,
 * which Google *rejects* — registering it would mean proving ownership of Mozilla's domain.
 * Firefox 86 added a loopback form built from the same subdomain as the escape hatch, and
 * launchWebAuthFlow intercepts it internally with no server listening. See Bugzilla 1635344.
 */
export function toGoogleRedirectUri(redirectUrl) {
  const { hostname } = new URL(redirectUrl);
  if (!hostname.endsWith('.extensions.allizom.org')) return redirectUrl;
  return `http://127.0.0.1/mozoauth2/${hostname.split('.')[0]}`;
}

export const getRedirectUri = () => toGoogleRedirectUri(api.identity.getRedirectURL());

/**
 * The implicit flow: Google hands back an access token in the redirect fragment.
 * There is no refresh token, and therefore no client secret to hide anywhere.
 * `prompt=none` makes the silent path fail fast rather than show UI in a hidden window.
 */
function buildAuthUrl({ interactive, state, account }) {
  const params = {
    client_id: CLIENT_ID,
    response_type: 'token',
    redirect_uri: getRedirectUri(),
    scope: SCOPE,
    state,
  };
  // Silent renewal must fail fast rather than show UI in a hidden window. With several
  // Google accounts signed in, Google cannot renew silently unless told WHICH one, so the
  // account that owns the sheet is always named. Until one is known, the user picks.
  if (account) params.login_hint = account;
  if (!interactive) params.prompt = 'none';
  else if (!account) params.prompt = 'select_account';

  const url = new URL(AUTH_ENDPOINT);
  url.search = new URLSearchParams(params).toString();
  return url.toString();
}

async function readCachedToken() {
  const { [TOKEN_KEY]: cached } = await sessionStore.get(TOKEN_KEY);
  if (!cached?.token || cached.expiresAt - EXPIRY_SKEW_MS <= Date.now()) return null;
  return cached.token;
}

export async function invalidateToken() {
  await sessionStore.remove(TOKEN_KEY);
}

/** Which Google account a token belongs to, or null if that cannot be determined now. */
async function accountOf(token) {
  try {
    const response = await fetch(ABOUT_ENDPOINT, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return null;
    return (await response.json()).user?.emailAddress?.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Learns the account once a call on the user's own sheet has proved it is the right one. */
export async function rememberAccount(token) {
  if ((await getSettings()).account) return;
  const account = await accountOf(token);
  if (account) await setSettings({ account });
}

/** Neither browser times out a silent request reliably, and a hung one would block every sync. */
const SILENT_TIMEOUT_MS = 20_000;

const withTimeout = (promise, ms) => {
  let timer;
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Silent sign-in timed out')), ms);
  });
  return Promise.race([promise, expiry]).finally(() => clearTimeout(timer));
};

/** Any HTTP answer at all, even a refusal, proves Google can be reached. */
async function googleReachable() {
  try {
    await fetch(ABOUT_ENDPOINT, { headers: { Authorization: 'Bearer none' } });
    return true;
  } catch {
    return false;
  }
}

async function launchFlow(interactive) {
  const state = crypto.randomUUID();
  const { account, sheetId } = await getSettings();

  let redirect;
  try {
    const flow = api.identity.launchWebAuthFlow({
      url: buildAuthUrl({ interactive, state, account }),
      interactive,
      ...(interactive ? {} : SILENT_OPTIONS),
    });
    redirect = await (interactive ? flow : withTimeout(flow, SILENT_TIMEOUT_MS));
  } catch (error) {
    const message = error?.message ?? 'Authorization failed';
    // Not trusted as "signed out" yet: Firefox reports a dead network with the very same
    // "Requires user interaction" text. A real refusal arrives as an error in the redirect.
    throw new AuthError(message, { transient: !interactive });
  }

  if (!redirect) throw new AuthError('Authorization was cancelled', { needsInteraction: !interactive });

  const url = new URL(redirect);
  const params = new URLSearchParams(url.hash.slice(1));

  const failure = params.get('error') ?? url.searchParams.get('error');
  if (failure) throw new AuthError(`Google returned "${failure}"`, { needsInteraction: !interactive });

  if (params.get('state') !== state) throw new AuthError('Authorization state did not match');

  const token = params.get('access_token');
  if (!token) throw new AuthError('Google returned no access token', { needsInteraction: !interactive });

  // Google's consent screen presents the scope as a CHECKBOX the user can skip; the
  // redirect reports what was actually granted. A token without our scope would pass
  // sign-in and then 403 on the first API call — reject it here with usable guidance.
  const granted = (params.get('scope') ?? '').split(' ');
  if (!granted.includes(SCOPES[0])) {
    throw new AuthError(
      'Google access was not granted. On the Google sign-in screen, tick the checkbox that lets ' +
        'SheetBookmark manage its own spreadsheet, then press Continue.',
      { needsInteraction: true },
    );
  }

  // The user can still pick another account in Google's window. Using that token would make
  // the sheet look deleted, so refuse it and say which account is needed.
  const actual = await accountOf(token);
  if (account && actual && actual !== account) {
    throw new AuthError(`You signed in as ${actual}, but your bookmark sheet belongs to ${account}. Sign in again and choose ${account}.`, {
      needsInteraction: true,
    });
  }
  // Connecting for the first time: the account just picked is the one to stay with.
  if (!account && !sheetId && interactive && actual) await setSettings({ account: actual });

  const lifetimeSeconds = Number(params.get('expires_in')) || 3600;
  await sessionStore.set({ [TOKEN_KEY]: { token, expiresAt: Date.now() + lifetimeSeconds * 1000 } });
  return token;
}

/**
 * Returns a usable access token, renewing it silently against the browser's Google
 * session when it can. Only escalates to a visible window when `interactive` is set;
 * otherwise it raises an AuthError the caller surfaces as a "sign in" prompt.
 */
let inFlight = null;

async function silentToken() {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await launchFlow(false);
    } catch (error) {
      if (!error.transient) throw error;
      if (attempt >= SILENT_RETRY_MS.length) {
        // Google is reachable yet still will not renew silently: only the user can help.
        if (/interaction|not approve/i.test(error.message) && (await googleReachable())) error.transient = false;
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, SILENT_RETRY_MS[attempt]));
    }
  }
}

async function acquireToken(interactive, choose) {
  // Connect with no known account: always let the user pick, never adopt one silently.
  const mustChoose = choose && !(await getSettings()).account;
  const cached = mustChoose ? null : await readCachedToken();
  if (cached) return cached;

  if (!isConfiguredBuild()) {
    throw new AuthError('This build has no Google client ID configured', { needsInteraction: true });
  }

  if (!mustChoose) {
    try {
      return await silentToken();
    } catch (error) {
      await logError('silent-sign-in', error);
      if (!interactive) {
        if (error.transient) throw error;
        throw new AuthError('Google sign-in required', { needsInteraction: true });
      }
    }
  }
  return launchFlow(true);
}

/**
 * Single-flight: the retry alarm and a popup action can both need a token at once. Two
 * concurrent launchWebAuthFlow calls open two consent windows and one errors — so share
 * one in-flight promise. Interactive callers still get to escalate if the shared silent
 * attempt failed.
 */
export async function getToken({ interactive = false, choose = false } = {}) {
  if (inFlight) {
    try {
      return await inFlight;
    } catch (error) {
      if (!interactive) throw error;
    }
  }
  inFlight = acquireToken(interactive, choose);
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}
