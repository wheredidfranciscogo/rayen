// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  MAX_PLANTS,
  countDue,
  dayIn,
  isDay,
  isPushAddress,
  messageFor,
  parseEndpoint,
  parseReminder,
} from './remind';

const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const GOOD = {
  subscription: { endpoint: 'https://web.push.apple.com/QGv8example', keys: KEYS },
  tz: 'Australia/Melbourne',
  dues: ['2026-12-01', '2026-12-04'],
};

describe('push addresses', () => {
  it('accepts the push services browsers use', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect(isPushAddress(url), url).toBe(true);
    }
  });

  it('refuses everything else, so the server cannot be pointed at an arbitrary host', () => {
    for (const url of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://evil.example/push',
      'https://fcm.googleapis.com.evil.example/x',
      'https://web.push.apple.com:8443/abc',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'not a url',
      '',
      42,
      null,
    ]) {
      expect(isPushAddress(url), String(url)).toBe(false);
    }
  });
});

describe('dates', () => {
  it('accepts real calendar days only', () => {
    expect(isDay('2026-12-01')).toBe(true);
    expect(isDay('2026-02-31')).toBe(false);
    expect(isDay('2026-1-1')).toBe(false);
    expect(isDay('tomorrow')).toBe(false);
  });
});

describe('what the server will store', () => {
  it('accepts a good request and keeps only the checked fields', () => {
    const parsed = parseReminder({ ...GOOD, names: ['Fern'], extra: 1, subscription: { ...GOOD.subscription, expirationTime: null, name: 'Fern' } });
    expect(parsed).toEqual({ ok: true, value: GOOD });
  });

  it('refuses a bad address, keys, timezone or dates', () => {
    const bad = (patch: Record<string, unknown>) => parseReminder({ ...GOOD, ...patch }).ok;
    expect(bad({ subscription: { ...GOOD.subscription, endpoint: 'https://evil.example/x' } })).toBe(false);
    expect(bad({ subscription: { ...GOOD.subscription, keys: { ...KEYS, auth: 'has spaces' } } })).toBe(false);
    expect(bad({ subscription: { ...GOOD.subscription, keys: { p256dh: KEYS.p256dh } } })).toBe(false);
    expect(bad({ tz: 'Mars/Olympus_Mons' })).toBe(false);
    expect(bad({ dues: ['2026-12-01', 'Fern needs water'] })).toBe(false);
    expect(bad({ dues: 'soon' })).toBe(false);
    expect(bad({ dues: Array.from({ length: MAX_PLANTS + 1 }, () => '2026-12-01') })).toBe(false);
    expect(parseReminder(null).ok).toBe(false);
    expect(parseReminder('hello').ok).toBe(false);
  });

  it('reads an unsubscribe request', () => {
    expect(parseEndpoint({ endpoint: GOOD.subscription.endpoint })).toEqual({ ok: true, value: GOOD.subscription.endpoint });
    expect(parseEndpoint({ endpoint: 'https://evil.example/x' }).ok).toBe(false);
    expect(parseEndpoint(undefined).ok).toBe(false);
  });
});

describe('what counts as today', () => {
  // 07:00 UTC on 1 December is 18:00 that evening in Melbourne (UTC+11 in summer).
  const sevenUtc = new Date('2026-12-01T07:00:00Z');

  it('uses the phone’s own calendar day, not the server’s', () => {
    expect(dayIn('Australia/Melbourne', sevenUtc)).toBe('2026-12-01');
    expect(dayIn('America/Los_Angeles', sevenUtc)).toBe('2026-11-30');
    expect(dayIn('Pacific/Auckland', new Date('2026-12-01T12:30:00Z'))).toBe('2026-12-02');
  });

  it('counts plants due today and earlier, and treats overdue the same as due', () => {
    const reminder = { tz: 'Australia/Melbourne', dues: ['2026-11-20', '2026-12-01', '2026-12-02', '2027-01-10'] };
    expect(countDue(reminder, sevenUtc)).toBe(2);
    expect(countDue({ ...reminder, dues: [] }, sevenUtc)).toBe(0);
  });

  it('is the other side of the date line for someone far away', () => {
    const reminder = { tz: 'America/Los_Angeles', dues: ['2026-12-01'] };
    expect(countDue(reminder, sevenUtc)).toBe(0); // still 30 November in Los Angeles
  });
});

describe('what it says', () => {
  it('says nothing when nothing is due', () => {
    expect(messageFor(0)).toBeNull();
  });

  it('says that water is wanted, in the app’s calm voice', () => {
    expect(messageFor(1)).toEqual({ title: 'Rayen', body: 'One plant would like a drink.' });
    expect(messageFor(3)).toEqual({ title: 'Rayen', body: '3 plants would like a drink.' });
  });

  it('never says how late, and never scolds (D12)', () => {
    for (const n of [1, 2, 9, 40]) {
      const text = messageFor(n)!.body.toLowerCase();
      expect(text).not.toMatch(/late|overdue|days|neglect|forgot|!|dying|dead|streak/);
    }
  });
});
