// The old chatbot's method: paste yearly totals and the top origins into the prompt, and trust the reply.
import { rank, type Dataset } from "../shared/data.ts";
import type { CountryNames } from "../shared/names.ts";
import type { Outcome } from "./grade.ts";

export function baselinePrompt(data: Dataset): string {
  const byYear = data.years.map((y) => `${y}: ${data.total("refugees", y)}`).join(", ");
  const sums = new Map<string, number>();
  for (const y of data.years) for (const [iso, n] of data.groupBy("origin", "refugees", y)) sums.set(iso, (sums.get(iso) ?? 0) + n);
  const top = rank(sums).slice(0, 5).map(({ iso, value }) => `${data.name(iso)}: ${value}`).join(", ");
  return `Answer the question about refugee data.
Here's some relevant migration data:
- Refugees by year: ${byYear}
- Top origin countries, all years added together: ${top}

Reply with JSON only: {"status": "answer" | "clarify" | "refuse", "country": string or null, "value": number or null}.
"value" is the figure asked for. For a question about which country, "country" is the top one. For a trend, "value" is the latest figure.
Use "clarify" if a country name could mean two countries. Use "refuse" if refugee counts by country and year (${data.from} to ${data.to}) can't answer the question.`;
}

export const BASELINE_SCHEMA = {
  type: "object",
  properties: { status: { type: "string", enum: ["answer", "clarify", "refuse"] }, country: { type: ["string", "null"] }, value: { type: ["number", "null"] } },
  required: ["status", "country", "value"],
};

export function baselineOutcome(reply: unknown, names: CountryNames): Outcome {
  const r = reply as { status?: string; country?: unknown; value?: unknown } | null;
  if (r?.status === "clarify" || r?.status === "refuse") return { kind: r.status };
  if (r?.status !== "answer") return { kind: "error", message: "The reply wasn't in the format asked for" };
  const isos = typeof r.country === "string" ? names.resolve(r.country) : [];
  return { kind: "answer", country: isos[0] ?? null, value: Number(r.value ?? NaN) };
}
