'use strict';

// Known AI chat services. The shield works on any site; for these it also
// knows which request carries the prompt, so the preview appears reliably
// even if the typed text could not be observed. Endpoints are not official
// APIs and may change; the generic detection (text the user typed and sent)
// still applies then.

const PROVIDERS = [
  { id: 'chatgpt', name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'],
    prompt: /^\/backend-(?:api|anon)\/(?:f\/)?conversation(?:\/prepare)?$/ },
  { id: 'claude', name: 'Claude', hosts: ['claude.ai'],
    prompt: /^\/api\/organizations\/[^/]+\/chat_conversations\/[^/]+\/(?:completion|retry_completion)$/ },
  { id: 'gemini', name: 'Gemini', hosts: ['gemini.google.com'],
    prompt: /\/StreamGenerate$/ },
  { id: 'mistral', name: 'Le Chat', hosts: ['chat.mistral.ai'], prompt: null },
  { id: 'perplexity', name: 'Perplexity', hosts: ['www.perplexity.ai', 'perplexity.ai'],
    prompt: /^\/rest\/sse\/perplexity_ask$/ },
  { id: 'deepl', name: 'DeepL', hosts: ['www.deepl.com', 'deepl.com'], prompt: null },
];

function providerFor(url) {
  let host;
  try { host = new URL(url).hostname; } catch (_) { return null; }
  return PROVIDERS.find((p) => p.hosts.some((h) => host === h || host.endsWith(`.${h}`))) || null;
}

function isPromptEndpoint(url, method) {
  if (method !== 'POST') return false;
  const p = providerFor(url);
  if (!p || !p.prompt) return false;
  try { return p.prompt.test(new URL(url).pathname); } catch (_) { return false; }
}

// Sign-in is left alone: the e-mail address or name typed on a login page
// must reach the provider unchanged (it already knows its own customers), or
// signing in would fail. Recognised by the sign-in services' hosts and by
// typical paths of login, registration and session requests.
const AUTH_HOSTS = [
  'accounts.google.com', 'auth.openai.com', 'login.microsoftonline.com', 'login.live.com',
  'appleid.apple.com', 'idmsa.apple.com', 'auth.mistral.ai',
];
// Sign-in services where everyone gets a host of their own
// ("anyone.auth0.com"): a sign-in, but not trusted on the name alone.
const AUTH_HOST_SUFFIXES = ['.auth0.com', '.clerk.accounts.dev', '.okta.com'];
// Only words that name signing in itself. Generic ones (session, token,
// verify, identity, challenge) are left out: services also use them for
// chats ("/sessions/1/messages"), and a sign-in request skips every check.
const AUTH_PATH = /(?:^|\/)(?:auth|oauth2?|login|logout|signin|sign-in|sign_in|signup|sign-up|sign_up|register|verify-email|magic[-_]?link|otp|sso|saml|passkey|webauthn|password|reset[-_]password|captcha)(?:[/._-]|$)/i;

/**
 * How a request looks like signing in:
 * - 'provider': a sign-in service of its own (Google, Microsoft, Apple,
 *   OpenAI …): it only ever gets what the user signs in with.
 * - 'host': a sign-in host by its name ("login.example.com"), also one at
 *   a service that hands out hosts to anyone ("anyone.auth0.com").
 * - 'path': a sign-in path on any host ("/auth/", "/login").
 * - null: not a sign-in.
 * Only 'provider' is trusted on its name alone: anyone can name a host or a
 * path like that (a tracker's "/collect/login.gif?d=…"), see shield.js.
 */
function authKind(url) {
  let u;
  try { u = new URL(url); } catch (_) { return null; }
  const host = u.hostname;
  if (AUTH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'provider';
  if (AUTH_HOST_SUFFIXES.some((s) => host.endsWith(s))) return 'host';
  if (/^(?:auth|login|accounts?|id|sso|signin)\./i.test(host)) return 'host';
  return AUTH_PATH.test(u.pathname) ? 'path' : null;
}

/** A host at a sign-in service that gives every customer one ("anyone.okta.com"). */
function isAuthTenant(url) {
  try { const { hostname } = new URL(url); return AUTH_HOST_SUFFIXES.some((s) => hostname.endsWith(s)); } catch (_) { return false; }
}

function isAuthRequest(url) {
  return authKind(url) !== null;
}

module.exports = { PROVIDERS, providerFor, isPromptEndpoint, isAuthRequest, authKind, isAuthTenant };
