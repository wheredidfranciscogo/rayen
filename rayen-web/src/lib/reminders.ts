/**
 * Reminders: the one thing in Rayen that talks to a server, and only if you ask.
 *
 * WHY THERE IS A SERVER AT ALL. A browser cannot wake a phone at six in the evening on its
 * own: the one API that tried (scheduled local notifications) never shipped beyond an
 * experiment in Chrome and does not exist on iOS. Web Push does work on iOS, since 16.4,
 * but only for an app added to the home screen, and only by a server sending the push. See
 * DECISIONS.md D15, which partly reverses the "no reminders" bet of D13.
 *
 * WHAT THE SERVER GETS. Your push address, your timezone, and one date per plant: the day
 * it is next due. No names, photographs, species or history, and nothing at all unless you
 * switched reminders on. `dueDays` is the whole of what leaves the phone, so it is the one
 * function here that must stay boring.
 */

import type { Plant } from '../data/types';
import { nextWateringDate } from './watering';

const ENDPOINT = '/api/remind';

/**
 * When the daily reminder goes out, in UTC. It must match the schedule in vercel.json
 * ("0 7 * * *"): the free plan runs one job a day, so everyone's reminder leaves at the
 * same instant and what changes is only what the clock says where you are.
 */
export const SEND_HOUR_UTC = 7;

/** That moment as the person's own clock shows it today, e.g. "6:00 pm". */
export function sendTimeLocal(now: Date = new Date()): string {
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), SEND_HOUR_UTC));
  return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** A local calendar date as YYYY-MM-DD. Not toISOString(), which would shift it to UTC. */
export function localDay(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** The day each plant next wants water. This, plus a timezone, is everything that is sent. */
export function dueDays(plants: readonly Plant[], now: Date): string[] {
  return plants.map((plant) => localDay(nextWateringDate(plant, now)));
}

export type Support =
  /** The browser can do it. */
  | 'ready'
  /** An iPhone or iPad where Rayen has not been added to the home screen yet. */
  | 'needs-install'
  | 'unsupported';

interface Environment {
  hasWorker: boolean;
  hasPush: boolean;
  hasNotification: boolean;
  production: boolean;
  userAgent: string;
  platform: string;
  touchPoints: number;
}

function environment(): Environment {
  return {
    hasWorker: 'serviceWorker' in navigator,
    hasPush: 'PushManager' in window,
    hasNotification: 'Notification' in window,
    production: Boolean((import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD),
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    touchPoints: navigator.maxTouchPoints,
  };
}

/**
 * On an iPhone, Safari hides the whole Push API from an ordinary tab: it appears only once
 * the page runs as a home-screen app. So "missing" there means "not installed yet", which
 * is something the person can fix, and worth saying differently from "this browser cannot".
 */
export function supportFrom(env: Environment): Support {
  if (!env.production) return 'unsupported'; // there is no worker in development
  if (env.hasWorker && env.hasPush && env.hasNotification) return 'ready';
  const apple = /iPhone|iPad|iPod/.test(env.userAgent) || (env.platform === 'MacIntel' && env.touchPoints > 1);
  return apple && env.hasWorker ? 'needs-install' : 'unsupported';
}

export function reminderSupport(): Support {
  return supportFrom(environment());
}

/** The standard conversion the Push API asks for: base64url text to bytes. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const padded = key + '='.repeat((4 - (key.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

async function send(method: 'POST' | 'DELETE', body: unknown): Promise<boolean> {
  try {
    const response = await fetch(ENDPOINT, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** True once the server has its keys: the GET answers 503 until reminders are set up. */
export async function reminderServerReady(): Promise<boolean> {
  try {
    return (await fetch(ENDPOINT)).ok;
  } catch {
    return false;
  }
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (reminderSupport() !== 'ready') return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export type TurnOn = 'on' | 'denied' | 'failed';

/**
 * Must be called straight from a tap: iOS only shows its permission prompt in answer to
 * one, so `requestPermission` is the first thing that happens, before any await.
 */
export async function turnOnReminders(plants: readonly Plant[]): Promise<TurnOn> {
  const asked = Notification.requestPermission();
  if ((await asked) !== 'granted') return 'denied';

  try {
    const keyResponse = await fetch(ENDPOINT);
    if (!keyResponse.ok) return 'failed';
    const { publicKey } = (await keyResponse.json()) as { publicKey: string };

    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      }));

    const saved = await send('POST', {
      subscription: subscription.toJSON(),
      tz: timeZone(),
      dues: dueDays(plants, new Date()),
    });
    if (!saved) {
      // Half on is worse than off: a phone subscribed to a server that never heard of it.
      await subscription.unsubscribe();
      return 'failed';
    }
    return 'on';
  } catch {
    return 'failed';
  }
}

/** Tell the server the new dates. Quietly does nothing if reminders are not on. */
export async function syncReminders(plants: readonly Plant[]): Promise<void> {
  if (reminderSupport() !== 'ready' || Notification.permission !== 'granted') return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  await send('POST', {
    subscription: subscription.toJSON(),
    tz: timeZone(),
    dues: dueDays(plants, new Date()),
  });
}

export async function turnOffReminders(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  // Tell the server first: if that fails the subscription still exists, so it can be tried
  // again, instead of being gone locally and left on the server for good.
  const forgotten = await send('DELETE', { endpoint: subscription.endpoint });
  if (forgotten) await subscription.unsubscribe();
  else throw new Error('could not reach the server');
}
