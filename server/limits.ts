// Stops one visitor from using up the day's free allowance for everyone.
import type { Database } from "./stored.ts";
import { fingerprint, later, Refusal, secret } from "./visit.ts";

/** How many of each, in how many minutes. A newsroom can share one address, so these leave room for a team. */
export const LIMITS = {
  ask: [60, 60],
  save: [60, 60],
  signup: [20, 24 * 60],
  signin: [40, 10],
  change: [300, 60],
  error: [20, 60],
} as const satisfies Record<string, readonly [count: number, minutes: number]>;
export type Limited = keyof typeof LIMITS;

/** Home connections get a whole block of IPv6 addresses, so the block counts as one visitor. */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}

const keys = new WeakMap<Database, { day: string; value: string }>();
/** Everyone's address is scrambled with the same key for a day, then the key is deleted. */
async function keyFor(db: Database, day: string): Promise<string> {
  const known = keys.get(db);
  if (known?.day === day) return known.value;
  const [, read] = await db.batch<{ value: string }>([
    db.prepare("INSERT OR IGNORE INTO day_keys (day, value) VALUES (?, ?)").bind(day, secret(40)),
    db.prepare("SELECT value FROM day_keys WHERE day = ?").bind(day),
  ]);
  const { value } = read.results[0];
  keys.set(db, { day, value });
  return value;
}

/** Counts one use, or refuses. Once someone is over a limit, nothing more is written for them. */
export async function limit(db: Database, request: Request, what: Limited, now = new Date()): Promise<void> {
  // Cloudflare sets this on every request, and visitors can't change it. It is missing only in tests.
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip) return;
  const [count, minutes] = LIMITS[what], length = minutes * 60_000;
  const visitor = await fingerprint(`${await keyFor(db, now.toISOString().slice(0, 10))} ${networkOf(ip)}`);
  const endsAt = new Date((Math.floor(now.getTime() / length) + 1) * length);
  const counted = await db.prepare("INSERT INTO limits (visitor, what, ends_at, used) VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < ? RETURNING used")
    .bind(visitor, what, endsAt.toISOString(), count).first();
  if (counted) return;
  const wait = Math.max(1, Math.ceil((endsAt.getTime() - now.getTime()) / 60_000));
  throw new Refusal(429, "slow_down", `That’s a lot of requests from your connection. Try again in ${wait === 1 ? "a minute" : wait < 120 ? `${wait} minutes` : `${Math.ceil(wait / 60)} hours`}.`);
}

/** Deletes finished counts, old keys and used sign-ins that have expired. The scheduled job runs this every minute. */
export async function tidyLimits(db: Database, now: Date): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM limits WHERE ends_at <= ?").bind(now.toISOString()),
    db.prepare("DELETE FROM used_challenges WHERE expires_at <= ?").bind(now.toISOString()),
    db.prepare("DELETE FROM day_keys WHERE day < ?").bind(now.toISOString().slice(0, 10)),
    db.prepare("DELETE FROM errors WHERE last_seen < ?").bind(later(now, -90 * 24 * 60)),
  ]);
}
