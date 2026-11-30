/**
 * The daily pass: for each phone, say something only if something is due.
 *
 * The store and the sender are passed in, so the rules (say nothing at zero, forget a
 * phone the push service says is gone, one bad phone never stops the rest) are tested
 * against an in-memory store and a fake sender, not by sending real notifications.
 */

import { countDue, messageFor, type Message, type Reminder } from './remind.js';
import type { Store } from './store.js';

export type Send = (subscription: Reminder['subscription'], message: Message) => Promise<void>;

export interface Report {
  checked: number;
  sent: number;
  removed: number;
  failed: number;
}

/** The push service answers 404 or 410 when a subscription no longer exists. */
function isGone(error: unknown): boolean {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  return status === 404 || status === 410;
}

export async function sendDue(store: Store, send: Send, now: Date): Promise<Report> {
  const report: Report = { checked: 0, sent: 0, removed: 0, failed: 0 };
  const everyone = await store.all();

  await Promise.all(
    everyone.map(async ({ key, reminder }) => {
      report.checked += 1;
      const message = messageFor(countDue(reminder, now));
      if (!message) return;
      try {
        await send(reminder.subscription, message);
        report.sent += 1;
      } catch (error) {
        if (isGone(error)) {
          await store.removeKey(key);
          report.removed += 1;
        } else {
          report.failed += 1;
        }
      }
    }),
  );
  return report;
}
