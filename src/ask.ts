import type { Dataset } from "../shared/data.ts";
import type { CountryNames } from "../shared/names.ts";
import { interpret, type Interpretation, type RawQuery } from "../shared/query.ts";
import { rulesQuery } from "../shared/rules.ts";

export type Asked = { result: Interpretation; readBy: "ai" | "rules"; raw: RawQuery; signature: string | null };

/** Asks the model for a query. If it can't be reached, or its allowance is spent, the fixed rules read the question. */
export async function ask(question: string, data: Dataset, names: CountryNames, signal: AbortSignal): Promise<Asked> {
  let raw: RawQuery | null = null, signature: string | null = null;
  try {
    const res = await fetch("./api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    });
    if (res.ok && res.headers.get("content-type")?.includes("json")) ({ query: raw = null, signature = null } = await res.json());
  } catch {
    if (signal.aborted) throw new DOMException("Stopped", "AbortError");
  }
  const readBy = raw ? "ai" : "rules";
  raw ??= rulesQuery(question, names, data.to);
  return { result: interpret(raw, question, data, names), readBy, raw, signature };
}
