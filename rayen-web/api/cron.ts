/**
 * GET /api/cron — the daily reminder pass, called by Vercel's cron (see vercel.json).
 *
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; anything else is refused, so nobody
 * can trigger a send by visiting the address. The free plan runs a cron once a day, which
 * is why the time is fixed rather than chosen per phone.
 */

import { sendNotification, setVapidDetails } from 'web-push';

import { sendDue } from './_lib/send.js';
import { upstash } from './_lib/store.js';

// web-push 4 is an ES-module package with named exports and no default one. A default
// import crashed the first deploy, and loading it through createRequire hid it from
// Vercel's bundler, which then shipped the function without it. Plain named imports are
// the one form that is both correct and traceable.
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('unauthorised', { status: 401 });
  }

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return new Response('reminders are not set up', { status: 503 });

  // A web address rather than an email: the push services only need a way to reach the
  // sender, and the maintainer's address is nobody's business.
  setVapidDetails('https://rayen-garden.vercel.app', publicKey, privateKey);

  const report = await sendDue(
    upstash(),
    (subscription, message) =>
      // A reminder that cannot be delivered within half a day is worth dropping: the next
      // morning's one says the same thing.
      sendNotification(subscription, JSON.stringify(message), { TTL: 12 * 60 * 60 }).then(() => undefined),
    new Date(),
  );

  return new Response(JSON.stringify(report), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
