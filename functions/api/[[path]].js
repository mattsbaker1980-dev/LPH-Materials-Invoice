// Cloudflare Pages Function: serves the same /api/* routes as worker/worker.js, on the site's own domain,
// so Cloudflare Access protects the API together with the pages. Needs the Pages project to have the
// D1 binding "DB" and the secret "GITHUB_TOKEN" (same as the old Worker).
import worker from '../../worker/worker.js';

export async function onRequest(context) {
  return worker.fetch(context.request, context.env, context);
}
