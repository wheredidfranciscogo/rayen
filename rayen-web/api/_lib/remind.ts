/**
 * What the reminder server knows, and how it decides to speak.
 *
 * The server holds, for each phone that opted in: a push address, the timezone, and one
 * calendar date per plant (the day it is next due). NOT names, photos, species or history.
 * That is the whole privacy position of the feature, so the shape is enforced here, on the
 * way in, rather than trusted from the app.
 *
 * Pure functions only, no network and no storage, so the rules can be tested exactly.
 * (Files under api/_lib are not served by Vercel: the underscore keeps them private.)
 */

export interface PushSubscriptionJSON {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Reminder {
  subscription: PushSubscriptionJSON;
  /** IANA name, e.g. "Australia/Melbourne". Decides what "today" means for this phone. */
  tz: string;
  /** One local calendar date (YYYY-MM-DD) per plant: the day it next wants water. */
  dues: string[];
}

/**
 * The server posts to whatever address it is given, so an open door here would let anyone
 * make it send requests to any host. Only the push services browsers actually use are
 * allowed: Chrome and Android, Firefox, Safari on Apple devices, and Edge.
 */
const PUSH_HOSTS: RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)?push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];

export const MAX_PLANTS = 200;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export function isPushAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** A real calendar date, not just the right shape: 2026-02-31 is refused. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

export function parseReminder(body: unknown): Parsed<Reminder> {
  if (typeof body !== 'object' || body === null) return { ok: false, reason: 'not an object' };
  const { subscription, tz, dues } = body as Record<string, unknown>;

  if (typeof subscription !== 'object' || subscription === null) {
    return { ok: false, reason: 'no subscription' };
  }
  const { endpoint, keys } = subscription as Record<string, unknown>;
  if (!isPushAddress(endpoint)) return { ok: false, reason: 'unrecognised push address' };
  if (typeof keys !== 'object' || keys === null) return { ok: false, reason: 'no keys' };
  const { p256dh, auth } = keys as Record<string, unknown>;
  if (typeof p256dh !== 'string' || !BASE64URL.test(p256dh) || p256dh.length > 200) {
    return { ok: false, reason: 'bad p256dh key' };
  }
  if (typeof auth !== 'string' || !BASE64URL.test(auth) || auth.length > 100) {
    return { ok: false, reason: 'bad auth key' };
  }
  if (!isTimeZone(tz)) return { ok: false, reason: 'bad timezone' };
  if (!Array.isArray(dues) || dues.length > MAX_PLANTS || !dues.every(isDay)) {
    return { ok: false, reason: 'bad dates' };
  }

  // Rebuilt from the checked fields, so nothing extra the caller sent is ever stored.
  return { ok: true, value: { subscription: { endpoint, keys: { p256dh, auth } }, tz, dues: [...dues] } };
}

export function parseEndpoint(body: unknown): Parsed<string> {
  const endpoint = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).endpoint : undefined;
  return isPushAddress(endpoint) ? { ok: true, value: endpoint } : { ok: false, reason: 'unrecognised push address' };
}

/** Today's calendar date as it is on that phone, e.g. "2026-12-01". */
export function dayIn(tz: string, now: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Plants due today or earlier. Overdue counts the same as due: nothing escalates. */
export function countDue(reminder: Pick<Reminder, 'dues' | 'tz'>, now: Date): number {
  const today = dayIn(reminder.tz, now);
  return reminder.dues.filter((day) => day <= today).length;
}

export interface Message {
  title: string;
  body: string;
}

/**
 * The wording is held to the same rule as the rest of the app (D12): it says that water is
 * wanted, never how late it is, and it never scores or scolds. null means say nothing.
 */
export function messageFor(count: number): Message | null {
  if (count <= 0) return null;
  return {
    title: 'Rayen',
    body: count === 1 ? 'One plant would like a drink.' : `${count} plants would like a drink.`,
  };
}
