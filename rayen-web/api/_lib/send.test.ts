// @vitest-environment node
import { describe, expect, it } from 'vitest';

import type { Reminder } from './remind';
import { sendDue } from './send';
import type { Store, Stored } from './store';

const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const phone = (name: string, dues: string[], tz = 'Australia/Melbourne'): Reminder => ({
  subscription: { endpoint: `https://web.push.apple.com/${name}`, keys: KEYS },
  tz,
  dues,
});

function memory(...reminders: Reminder[]): Store & { left: () => string[] } {
  const rows = new Map<string, Reminder>(reminders.map((r) => [r.subscription.endpoint, r]));
  return {
    put: async (r) => void rows.set(r.subscription.endpoint, r),
    remove: async (endpoint) => void rows.delete(endpoint),
    removeKey: async (key) => void rows.delete(key),
    all: async (): Promise<Stored[]> => [...rows].map(([key, reminder]) => ({ key, reminder })),
    size: async () => rows.size,
    left: () => [...rows.keys()].map((k) => k.split('/').pop()!),
  };
}

// 18:00 in Melbourne on 1 December 2026.
const NOW = new Date('2026-12-01T07:00:00Z');

describe('the daily pass', () => {
  it('sends to a phone with something due, and says how many', async () => {
    const sent: Array<{ to: string; body: string }> = [];
    const store = memory(phone('a', ['2026-11-30', '2026-12-01', '2026-12-09']));

    const report = await sendDue(store, async (sub, msg) => void sent.push({ to: sub.endpoint, body: msg.body }), NOW);

    expect(sent).toEqual([{ to: 'https://web.push.apple.com/a', body: '2 plants would like a drink.' }]);
    expect(report).toEqual({ checked: 1, sent: 1, removed: 0, failed: 0 });
  });

  it('says nothing to a phone with nothing due', async () => {
    const sent: string[] = [];
    const store = memory(phone('a', ['2026-12-05']), phone('b', []));

    const report = await sendDue(store, async (sub) => void sent.push(sub.endpoint), NOW);

    expect(sent).toEqual([]);
    expect(report).toMatchObject({ checked: 2, sent: 0 });
  });

  it('forgets a phone the push service says is gone, and keeps the rest', async () => {
    const store = memory(phone('gone', ['2026-12-01']), phone('here', ['2026-12-01']));
    const sent: string[] = [];

    const report = await sendDue(
      store,
      async (sub) => {
        if (sub.endpoint.endsWith('/gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
        sent.push(sub.endpoint);
      },
      NOW,
    );

    expect(store.left()).toEqual(['here']);
    expect(sent).toEqual(['https://web.push.apple.com/here']);
    expect(report).toEqual({ checked: 2, sent: 1, removed: 1, failed: 0 });
  });

  it('keeps a phone after a failure that may be temporary, and never stops the others', async () => {
    const store = memory(phone('flaky', ['2026-12-01']), phone('fine', ['2026-12-01']));
    const sent: string[] = [];

    const report = await sendDue(
      store,
      async (sub) => {
        if (sub.endpoint.endsWith('/flaky')) throw Object.assign(new Error('busy'), { statusCode: 503 });
        sent.push(sub.endpoint);
      },
      NOW,
    );

    expect(store.left().sort()).toEqual(['fine', 'flaky']);
    expect(report).toEqual({ checked: 2, sent: 1, removed: 0, failed: 1 });
  });

  it('judges each phone by its own calendar day', async () => {
    const sent: string[] = [];
    // Still 30 November in Los Angeles, so a plant due on 1 December is not due yet.
    const store = memory(phone('la', ['2026-12-01'], 'America/Los_Angeles'), phone('mel', ['2026-12-01']));

    await sendDue(store, async (sub) => void sent.push(sub.endpoint), NOW);

    expect(sent).toEqual(['https://web.push.apple.com/mel']);
  });
});
