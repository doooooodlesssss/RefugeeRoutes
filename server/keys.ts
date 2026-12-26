// Signs things the site hands out, so it can tell later that they came from here.
import type { Database } from "./stored.ts";
import { secret } from "./visit.ts";

type Purpose = "answers" | "sign-in";
const keys = new WeakMap<Database, Map<Purpose, Promise<CryptoKey>>>();

/** One random key for each purpose, made the first time it's needed. */
function keyFor(db: Database, purpose: Purpose): Promise<CryptoKey> {
  const mine = keys.get(db) ?? new Map<Purpose, Promise<CryptoKey>>();
  keys.set(db, mine);
  let key = mine.get(purpose);
  if (!key) {
    key = (async () => {
      const [, read] = await db.batch<{ value: string }>([
        db.prepare("INSERT OR IGNORE INTO site_keys (name, value) VALUES (?, ?)").bind(purpose, secret(52)),
        db.prepare("SELECT value FROM site_keys WHERE name = ?").bind(purpose),
      ]);
      return crypto.subtle.importKey("raw", new TextEncoder().encode(read.results[0].value), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    })();
    mine.set(purpose, key);
    // A failed read must not be remembered.
    key.catch(() => mine.delete(purpose));
  }
  return key;
}

export async function sign(db: Database, purpose: Purpose, text: string): Promise<string> {
  const signed = new Uint8Array(await crypto.subtle.sign("HMAC", await keyFor(db, purpose), new TextEncoder().encode(text)));
  return [...signed].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function isSigned(db: Database, purpose: Purpose, text: string, signature: unknown): Promise<boolean> {
  if (typeof signature !== "string" || !/^[0-9a-f]{64}$/.test(signature)) return false;
  return crypto.subtle.verify("HMAC", await keyFor(db, purpose), Uint8Array.from(signature.match(/../g)!, (b) => parseInt(b, 16)), new TextEncoder().encode(text));
}
/** What is signed for a question the AI has read. */
export const readingOf = (question: string, query: unknown) => JSON.stringify([question.trim().replace(/\s+/g, " ").toLowerCase(), query]);
