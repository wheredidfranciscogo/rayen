/**
 * Where reminders are kept: Upstash Redis, added to the Vercel project from its Storage tab.
 *
 * One record per phone, under a key made from a hash of its push address (so the address
 * itself, which is a credential for pushing to that phone, is not what sits in a key
 * name), plus one set listing the keys so the daily job can find them without scanning.
 * A record that is not refreshed for a year expires on its own: the app re-sends its dates
 * whenever it opens, so an expired record is a phone that stopped using Rayen.
 */

import { createHash } from 'node:crypto';

import { Redis } from '@upstash/redis';

import type { Reminder } from './remind.js';

export interface Stored {
  key: string;
  reminder: Reminder;
}

export interface Store {
  put(reminder: Reminder): Promise<void>;
  remove(endpoint: string): Promise<void>;
  removeKey(key: string): Promise<void>;
  all(): Promise<Stored[]>;
  size(): Promise<number>;
}

const SET = 'rayen:subs';
const YEAR = 60 * 60 * 24 * 365;

export function keyFor(endpoint: string): string {
  return `rayen:sub:${createHash('sha256').update(endpoint).digest('hex').slice(0, 40)}`;
}

export function upstash(): Store {
  // The Vercel integration names these KV_REST_API_*; Upstash's own console says UPSTASH_*.
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('reminder storage is not configured');
  const redis = new Redis({ url, token });

  return {
    async put(reminder) {
      const key = keyFor(reminder.subscription.endpoint);
      await redis.set(key, reminder, { ex: YEAR });
      await redis.sadd(SET, key);
    },
    async remove(endpoint) {
      await this.removeKey(keyFor(endpoint));
    },
    async removeKey(key) {
      await redis.del(key);
      await redis.srem(SET, key);
    },
    async all() {
      const keys = (await redis.smembers(SET)) as string[];
      if (keys.length === 0) return [];
      const records = await redis.mget<Array<Reminder | null>>(...keys);
      const found: Stored[] = [];
      for (let i = 0; i < keys.length; i += 1) {
        const reminder = records[i];
        if (reminder) found.push({ key: keys[i]!, reminder });
        else await redis.srem(SET, keys[i]!); // expired: tidy the list
      }
      return found;
    },
    async size() {
      return redis.scard(SET);
    },
  };
}
