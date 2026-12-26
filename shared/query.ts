// The small structured query a question becomes, and the checks it must pass before it runs.
// Whatever wrote the query (a model or the rules in rules.ts), it goes through interpret().
import { MEASURES, type Dataset, type Measure, type Role } from "./data.ts";
import type { CountryNames } from "./names.ts";

export const REASONS = ["forecast", "arrivals", "route", "inside_country", "person", "opinion", "not_in_data"] as const;
export type Reason = (typeof REASONS)[number] | "year_out_of_range" | "not_understood";

/** What the model returns. Countries are names, never codes, and there is nowhere to put an answer. */
export type RawQuery = {
  intent: "total" | "rank" | "trend" | "compare" | "refuse";
  group?: string | null;
  from?: string[] | null;
  living_in?: string[] | null;
  rank_by?: "origin" | "host" | null;
  measure?: "count" | "change" | "per_resident" | "per_income" | null;
  start_year?: number | null;
  end_year?: number | null;
  order?: "most" | "least" | null;
  limit?: number | null;
  reason?: string | null;
};

const nameList = { type: "array", items: { type: "string" } };
const year = { type: ["integer", "null"] };
export const RAW_QUERY_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string", enum: ["total", "rank", "trend", "compare", "refuse"] },
    group: { type: "string", enum: [...MEASURES] },
    from: nameList,
    living_in: nameList,
    rank_by: { type: ["string", "null"], enum: ["origin", "host", null] },
    measure: { type: "string", enum: ["count", "change", "per_resident", "per_income"] },
    start_year: year,
    end_year: year,
    order: { type: "string", enum: ["most", "least"] },
    limit: { type: ["integer", "null"] },
    reason: { type: ["string", "null"], enum: [...REASONS, null] },
  },
  required: ["intent", "group", "from", "living_in", "rank_by", "measure", "start_year", "end_year", "order", "limit", "reason"],
} as const;

export type Query = {
  intent: "total" | "rank" | "trend" | "compare";
  group: Measure;
  origins: string[];
  hosts: string[];
  /** Which side is listed. Null for a single total or trend. */
  by: Role | null;
  measure: "count" | "change" | "per_resident" | "per_income";
  /** For a change, counts at the end of `start` are taken away from counts at the end of `end`. */
  start: number | null;
  end: number;
  order: "most" | "least";
  limit: number;
};

export type Interpretation =
  | { kind: "query"; query: Query }
  | { kind: "clarify"; word: string; options: string[] }
  | { kind: "refuse"; reason: Reason; detail?: string };

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;

const FUTURE = /\b(next (year|decade|month|\w+ years)|will|forecast|predict\w*|projection|in the future|going to|tomorrow|upcoming)\b/i;
const explicitYears = (question: string) => [...question.matchAll(/\b(1[5-9]\d\d|20\d\d|21\d\d)\b/g)].map((m) => Number(m[1]));

const refuse = (reason: Reason, detail?: string): Interpretation => ({ kind: "refuse", reason, detail });
const unique = <T>(list: T[]) => [...new Set(list)];

export function interpret(raw: RawQuery, question: string, data: Dataset, names: CountryNames): Interpretation {
  // 1. Things code can tell from the question alone, whatever the model said.
  const asked = explicitYears(question);
  if (FUTURE.test(question) || asked.some((y) => y > data.to)) return refuse("forecast");
  if (asked.some((y) => y < data.from)) return refuse("year_out_of_range");
  const mentions = names.find(question);
  const unclear = mentions.find((m) => m.isos.length > 1);
  if (unclear) return { kind: "clarify", word: unclear.text, options: unclear.isos };

  // 2. The shape of what came back.
  if (!raw || typeof raw !== "object") return refuse("not_understood");
  // Models sometimes name a reason to refuse but forget to set the intent. The reason counts.
  if (raw.intent === "refuse" || (REASONS as readonly string[]).includes(raw.reason ?? "")) {
    return refuse((REASONS as readonly string[]).includes(raw.reason ?? "") ? (raw.reason as Reason) : "not_in_data");
  }
  if (!["total", "rank", "trend", "compare"].includes(raw.intent)) return refuse("not_understood");
  const group = (raw.group ?? "refugees") as Measure;
  if (!MEASURES.includes(group)) return refuse("not_understood");

  // 3. Countries: every name must be one we know, and none the person typed may be dropped or added.
  const sides: Record<Role, string[]> = { origin: [], host: [] };
  for (const [role, list] of [["origin", raw.from], ["host", raw.living_in]] as const) {
    for (const name of Array.isArray(list) ? list : []) {
      const isos = names.resolve(String(name));
      if (isos.length > 1) return { kind: "clarify", word: String(name), options: isos };
      if (!isos.length) return refuse("not_understood", `I don’t know a country called “${name}”.`);
      sides[role].push(isos[0]);
    }
  }
  const origins = unique(sides.origin), hosts = unique(sides.host);
  const inQuestion = new Set(mentions.map((m) => m.isos[0]));
  const inQuery = new Set([...origins, ...hosts]);
  if ([...inQuestion].some((iso) => !inQuery.has(iso)) || [...inQuery].some((iso) => !inQuestion.has(iso))) {
    return refuse("not_understood", "The query didn’t use the same countries as the question.");
  }

  // UNRWA only registers Palestine refugees, so naming them adds nothing.
  if (group === "unrwa") origins.length = 0;

  // 4. Years: the ones typed must be used, and must be inside the data.
  const whole = (n: unknown) => (typeof n === "number" && Number.isInteger(n) ? n : null);
  let start = whole(raw.start_year);
  const end = whole(raw.end_year) ?? data.to;
  if (asked.some((y) => y !== start && y !== end)) return refuse("not_understood", "The query didn’t use the years in the question.");
  if ((start !== null && start < data.from) || end > data.to || end < data.from) return refuse("year_out_of_range");

  const intent = raw.intent;
  let measure = raw.measure ?? "count";
  if (!["count", "change", "per_resident", "per_income"].includes(measure)) measure = "count";
  // A count is for one moment. With two years it has to be a change, or the first year would be dropped without a word.
  if (start === end) start = null;
  if (measure === "count" && start !== null && raw.intent !== "trend") measure = "change";
  if (measure === "change" && start === null) return refuse("not_understood", "A change needs a year to start from.");
  // "Since 2023" should include what happened during 2023, so it starts from the count before it.
  if (measure === "change" && start !== null && start > data.from && new RegExp(`\\bsince (the (start|beginning) of )?${start}\\b`, "i").test(question)) start -= 1;
  if (measure !== "change" && intent !== "trend") start = null;
  if (start !== null && start >= end) return refuse("not_understood", "The first year has to come before the last.");
  const since = data.reportedSince[group];
  if (end < since || (measure === "change" && start !== null && start < since)) {
    return refuse("year_out_of_range", `UNHCR's figures for this group start in ${since}.`);
  }

  // 5. Which side is listed.
  let by: Role | null = null;
  if (intent === "rank") {
    by = raw.rank_by === "origin" || raw.rank_by === "host" ? raw.rank_by : origins.length ? "host" : "origin";
    if (measure === "per_resident" || measure === "per_income") by = "host";
  } else if (intent === "compare") {
    by = hosts.length > 1 ? "host" : "origin";
    if ((by === "host" ? hosts : origins).length < 2) return refuse("not_understood", "A comparison needs at least two countries.");
  }
  if ((measure === "per_resident" || measure === "per_income") && by !== "host") measure = "count";

  const limit = Math.min(Math.max(whole(raw.limit) ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  return {
    kind: "query",
    query: { intent, group, origins, hosts, by, measure, start, end, order: raw.order === "least" ? "least" : "most", limit: intent === "rank" ? limit : DEFAULT_LIMIT },
  };
}
