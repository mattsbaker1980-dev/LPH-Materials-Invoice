// Every request to the Pages site must carry a valid Cloudflare Access sign-in (the Cf-Access-Jwt-Assertion
// header Access adds after login). Requests that reach the site some other way -- e.g. the address with a
// trailing dot ("...pages.dev."), which the Access app does not cover -- are refused instead of served.
const TEAM = 'https://lph-tools.cloudflareaccess.com';
const ALLOWED_DOMAIN = '@lphservice.com';
let keysCache = null, keysAt = 0;

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function keys() {
  if (keysCache && Date.now() - keysAt < 3600e3) return keysCache;
  const r = await fetch(TEAM + '/cdn-cgi/access/certs');
  keysCache = (await r.json()).keys || []; keysAt = Date.now();
  return keysCache;
}

async function verify(token) {
  const [h, p, sig] = String(token || '').split('.');
  if (!h || !p || !sig) return null;
  const head = json(h), body = json(p);
  const jwk = (await keys()).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(h + '.' + p));
  if (!ok) return null;
  if (body.iss && body.iss !== TEAM) return null;
  if (body.exp && body.exp * 1000 < Date.now()) return null;
  if (!String(body.email || '').toLowerCase().endsWith(ALLOWED_DOMAIN)) return null;
  return body;
}

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  let user = null;
  try { user = await verify(request.headers.get('Cf-Access-Jwt-Assertion')); } catch (e) { user = null; }
  if (user) return context.next();
  const clean = 'https://' + url.hostname.replace(/\.+$/, '') + '/';
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Sign in required</title>
     <body style="font-family:system-ui;max-width:560px;margin:80px auto;line-height:1.5">
     <h2>Sign in required</h2>
     <p>This LPH tool is only for signed-in LPH staff. Open <a href="${clean}">${clean}</a> and sign in with your @lphservice.com email.</p>
     </body>`,
    { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
