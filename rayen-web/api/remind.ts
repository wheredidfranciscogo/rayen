/**
 * POST   /api/remind   a phone opts in, or refreshes its dates. Body: { subscription, tz, dues }
 * DELETE /api/remind   a phone opts out.                         Body: { endpoint }
 * GET    /api/remind   the public key a browser needs to subscribe.
 *
 * Everything that arrives is checked and rebuilt in _lib/remind.ts before it is stored.
 */

import { parseEndpoint, parseReminder } from './_lib/remind.js';
import { upstash } from './_lib/store.js';

/** A hard stop on how many phones this can hold, so a flood cannot run up the bill. */
const MAX_PHONES = 2000;
const MAX_BODY = 20_000;

const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new RangeError('too large');
  return JSON.parse(text);
}

export function GET(): Response {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  return publicKey ? json({ publicKey }) : json({ error: 'reminders are not set up' }, 503);
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await readJson(request);
  } catch {
    return json({ error: 'unreadable request' }, 400);
  }
  const parsed = parseReminder(body);
  if (!parsed.ok) return json({ error: parsed.reason }, 400);

  try {
    const store = upstash();
    // An existing phone is just refreshed; only a new one counts against the cap.
    if ((await store.size()) >= MAX_PHONES) {
      const known = (await store.all()).some(
        ({ reminder }) => reminder.subscription.endpoint === parsed.value.subscription.endpoint,
      );
      if (!known) return json({ error: 'full' }, 503);
    }
    await store.put(parsed.value);
    return json({ ok: true });
  } catch {
    return json({ error: 'could not save' }, 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await readJson(request);
  } catch {
    return json({ error: 'unreadable request' }, 400);
  }
  const parsed = parseEndpoint(body);
  if (!parsed.ok) return json({ error: parsed.reason }, 400);
  try {
    await upstash().remove(parsed.value);
    return json({ ok: true });
  } catch {
    return json({ error: 'could not remove' }, 500);
  }
}
