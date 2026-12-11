// Cloudflare Pages Function: serves the same /api/* routes as worker/worker.js on the Pages site's own
// domain, so Cloudflare Access protects pages, data and saving together. The Pages project needs the
// D1 binding "DB" (lph-job-review) and the secret "GITHUB_TOKEN".
import worker from '../../worker/worker.js';

export async function onRequest(context) {
  return worker.fetch(context.request, context.env, context);
}
