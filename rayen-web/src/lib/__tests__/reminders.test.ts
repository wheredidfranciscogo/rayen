import { describe, expect, it } from 'vitest';

import type { Plant } from '../../data/types';
import { dueDays, keyBytes, localDay, supportFrom } from '../reminders';

const plant = (id: string, lastWateredISO: string, waterEvery: number): Plant =>
  ({ id, name: `Secret name ${id}`, species: 'Secret species', lastWateredISO, waterEvery }) as unknown as Plant;

describe('what leaves the phone', () => {
  const now = new Date(2026, 11, 1, 18, 0); // 1 December 2026, local time

  it('is one local calendar date per plant, and nothing else', () => {
    const plants = [
      plant('fern', new Date(2026, 10, 24, 9).toISOString(), 7), // due 1 December
      plant('cactus', new Date(2026, 10, 30, 9).toISOString(), 14), // due 14 December
      plant('pothos', new Date(2026, 10, 1, 9).toISOString(), 5), // overdue since 6 November
    ];
    expect(dueDays(plants, now)).toEqual(['2026-12-01', '2026-12-14', '2026-11-06']);
  });

  it('carries no name, species or id', () => {
    const sent = JSON.stringify(dueDays([plant('fern', new Date(2026, 10, 24).toISOString(), 7)], now));
    expect(sent).not.toMatch(/Secret|fern/i);
  });

  it('is empty for an empty garden', () => {
    expect(dueDays([], now)).toEqual([]);
  });

  it('writes a date from the local calendar, not from UTC', () => {
    // 00:30 local on the 1st is still the previous day in UTC for anyone east of Greenwich.
    expect(localDay(new Date(2026, 11, 1, 0, 30))).toBe('2026-12-01');
    expect(localDay(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('who can have reminders', () => {
  const base = {
    hasWorker: true,
    hasPush: true,
    hasNotification: true,
    production: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    platform: 'iPhone',
    touchPoints: 5,
  };

  it('is ready when the browser has everything, including a home-screen app on iPhone', () => {
    expect(supportFrom(base)).toBe('ready');
  });

  it('asks an iPhone in an ordinary Safari tab to add Rayen to the home screen first', () => {
    expect(supportFrom({ ...base, hasPush: false, hasNotification: false })).toBe('needs-install');
    // An iPad that says it is a Mac is still an iPad.
    expect(
      supportFrom({ ...base, hasPush: false, hasNotification: false, userAgent: 'Macintosh', platform: 'MacIntel' }),
    ).toBe('needs-install');
  });

  it('says unsupported where the browser simply cannot, and in development', () => {
    expect(supportFrom({ ...base, hasPush: false, userAgent: 'Mozilla/5.0 (X11; Linux)', platform: 'Linux', touchPoints: 0 })).toBe('unsupported');
    expect(supportFrom({ ...base, production: false })).toBe('unsupported');
    expect(supportFrom({ ...base, hasWorker: false, hasPush: false, hasNotification: false })).toBe('unsupported');
  });
});

describe('the subscription key', () => {
  it('turns base64url text into the bytes the Push API wants', () => {
    // "hello" in base64url, with the padding removed.
    expect([...keyBytes('aGVsbG8')]).toEqual([104, 101, 108, 108, 111]);
    // The URL-safe alphabet: '-' and '_' stand for '+' and '/'.
    expect([...keyBytes('-_-_')]).toEqual([251, 255, 191]);
  });
});
