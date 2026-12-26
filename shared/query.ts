// The small structured query a question becomes, and the checks it must pass before it runs.
// Whatever wrote the query (a model or the rules in rules.ts), it goes through interpret().
import { hostRate, MEASURES, missedGroups, type Dataset, type Measure, type Missed, type Role } from "./data.ts";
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
  /** Groups counted apart from refugees that belong in this answer, because the question is about people. */
  also: Missed[];
  /** "Which country ranked 4th?" asks for one place in a list. */
  place: number | null;
  /** "Where does Germany rank?" asks for one country's place in a list. */
  subject: string | null;
};

export type Interpretation =
  | { kind: "query"; query: Query }
  | { kind: "clarify"; word: string; options: string[] }
  | { kind: "refuse"; reason: Reason; detail?: string };

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;

const FUTURE = /\b(next (year|decade|month|\w+ years)|will|forecast|predict\w*|projection|in the future|going to|tomorrow|upcoming)\b/i;
const explicitYears = (question: string) => [...question.matchAll(/\b(1[5-9]\d\d|20\d\d|21\d\d)\b/g)].map((m) => Number(m[1]));

const RATE = /\bper[- ](person|capita|head|resident|inhabitant|citizen|1,?000|thousand)\b|\b(relative to|compared (to|with)|given|for) (its|their|the) (size|population)\b/i;
/** Things people ask for that the query has no way to say. Better a clear no than a total that looks like an answer. */
const UNSUPPORTED: [RegExp, string][] = [
  [/%|\b(percent(age)?s?|proportion|fraction)\b|\b(?<!(largest|biggest|highest|greatest|smallest) )share\b/i, "I can’t work out shares or percentages yet. I can give you the two counts to compare."],
  [/\b(average|median|on average)\b/i, "I can’t work out averages yet. I can give totals, rankings, changes and rates for a country’s size."],
  [/\bhow many (different )?(countries|nations|nationalities)\b/i, "I can’t count countries yet. I can list the ones with the most people."],
  [/\b(exclud\w*|except|apart from|other than|besides|aside from|not counting|not including)\b/i, "I can’t leave countries out of a list yet. Ask for the whole list and skip the ones you don’t need."],
  [/\b(more|fewer|less|greater) than (\d|half|twice)|\b(at least|at most) \d|\b(twice|double|triple|half)\b/i, "I can’t filter by size yet. I can list the countries with the most or the fewest people."],
  [/\b(monthly|weekly|daily|quarterly|per (month|week|day)|each (month|week|day))\b/i, "The data has one count a year, so I can’t go into months or days."],
];

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
/** The place in a list a question asks for: "4th", "second largest", "number 3". */
export function askedPlace(question: string): number | null {
  const word = `(\\d{1,3})(?:st|nd|rd|th)|(${ORDINALS.join("|")})`;
  const m = question.match(new RegExp(`\\b(?:${word})[- ](?:most|least|fewest|biggest|largest|highest|greatest|smallest|lowest|main|top|place|position|in\\b|on\\b|for\\b)`, "i"))
    ?? question.match(new RegExp(`\\b(?:ranked|ranks|rank|came|comes|is|was|placed|finished)(?: in)?(?: the)? (?:${word})\\b`, "i"));
  if (m) return m[1] ? Number(m[1]) : ORDINALS.indexOf(m[2].toLowerCase()) + 1;
  const number = question.match(/\b(?:ranked|ranks|rank|place|position|number|no\.)\s*(?:at\s*)?#?(\d{1,3})\b|#(\d{1,3})\b/i);
  return number ? Number(number[1] ?? number[2]) : null;
}
const ASKS_POSITION = /\b(where|how high|what (number|place|position))\b.*\b(ranks?|ranked|placed|position|come (in|on) the (list|ranking))\b|\b(rank|ranking|position) of\b/i;

/** Asked where Venezuelans live, or about people, the answer has to count everyone. Asked for refugees or hosts, it keeps to refugees. Palestine refugees under UNRWA are refugees either way. */
export function alsoCounted(q: Pick<Query, "group" | "origins" | "hosts" | "end">, question: string, data: Dataset): Missed[] {
  if (q.group !== "refugees") return [];
  if (/\brefugees?\b/i.test(question) && !q.origins.includes("PSE")) return [];
  if (!q.origins.length && !/\bpeople\b/i.test(question)) return [];
  return missedGroups(data, q, q.end).map((m) => m.group);
}

const refuse = (reason: Reason, detail?: string): Interpretation => ({ kind: "refuse", reason, detail });
const unique = <T>(list: T[]) => [...new Set(list)];

const noFigures = (word: string) => `I don’t have figures for “${word}”. This data goes by country, using UNHCR’s list.`;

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
  const reason = (REASONS as readonly string[]).includes(raw.reason ?? "") ? (raw.reason as Reason) : null;
  if (reason && reason !== "not_in_data") return refuse(reason);

  // These explain a no better than "that isn't in this data" does.
  for (const [pattern, why] of UNSUPPORTED) if (pattern.test(question)) return refuse("not_understood", why);
  // A place we don't know must never turn into a figure for somewhere else.
  const [stranger] = names.unknown(question, false);
  if (stranger) return refuse("not_understood", noFigures(stranger));
  if (reason) return refuse(reason);

  if (!["total", "rank", "trend", "compare"].includes(raw.intent)) return refuse("not_understood");
  let group = (raw.group ?? "refugees") as Measure;
  if (!MEASURES.includes(group)) return refuse("not_understood");

  // "Palestinian refugees" means everyone, not only the ones on UNRWA's list, unless the question says so.
  const from = Array.isArray(raw.from) ? [...raw.from] : [];
  if (group === "unrwa" && !/\bunrwa\b/i.test(question) && mentions.some((m) => m.isos[0] === "PSE")) {
    group = "refugees";
    if (![...from, ...(Array.isArray(raw.living_in) ? raw.living_in : [])].some((n) => names.resolve(String(n))[0] === "PSE")) from.push("Palestine");
  }

  // 3. Countries: every name must be one we know, and none the person typed may be dropped or added.
  const sides: Record<Role, string[]> = { origin: [], host: [] };
  for (const [role, list] of [["origin", from], ["host", raw.living_in]] as const) {
    for (const name of Array.isArray(list) ? list : []) {
      const isos = names.resolve(String(name));
      if (isos.length > 1) return { kind: "clarify", word: String(name), options: isos };
      if (!isos.length) return refuse("not_understood", noFigures(String(name)));
      sides[role].push(isos[0]);
    }
  }
  const origins = unique(sides.origin), hosts = unique(sides.host);
  const inQuestion = new Set(mentions.map((m) => m.isos[0]));
  const inQuery = new Set([...origins, ...hosts]);
  if ([...inQuestion].some((iso) => !inQuery.has(iso)) || [...inQuery].some((iso) => !inQuestion.has(iso))) {
    return refuse("not_understood", "I couldn’t match every country in your question. Try asking about one at a time.");
  }

  // UNRWA only registers Palestine refugees, so naming them adds nothing. Any other country can only be where they live.
  if (group === "unrwa") {
    for (const iso of origins) if (iso !== "PSE" && !hosts.includes(iso)) hosts.push(iso);
    origins.length = 0;
  }

  // 4. Years: the ones typed must be used, and must be inside the data.
  const whole = (n: unknown) => (typeof n === "number" && Number.isInteger(n) ? n : null);
  let start = whole(raw.start_year);
  const end = whole(raw.end_year) ?? data.to;
  if (asked.some((y) => y !== start && y !== end)) return refuse("not_understood", "I couldn’t match the years in your question. Try naming one year, or a first and last year.");
  if ((start !== null && start < data.from) || end > data.to || end < data.from) return refuse("year_out_of_range");

  let intent = raw.intent as Query["intent"];
  let measure = raw.measure ?? "count";
  if (!["count", "change", "per_resident", "per_income"].includes(measure)) measure = "count";
  // A count is for one moment. With two years it has to be a change, or the first year would be dropped without a word.
  if (start === end) start = null;
  if (measure === "count" && start !== null && raw.intent !== "trend") measure = "change";
  // "How has it changed over time?" has no first year to subtract, so it wants the whole series.
  if (measure === "change" && start === null && (intent === "total" || intent === "trend")) [intent, measure] = ["trend", "count"];
  if (measure === "change" && start === null) return refuse("not_understood", "A change needs a year to start from.");
  // "Since 2023" should include what happened during 2023, so it starts from the count before it.
  if (measure === "change" && start !== null && start > data.from && new RegExp(`\\bsince (the (start|beginning) of )?${start}\\b`, "i").test(question)) start -= 1;
  const place = askedPlace(question);
  const position = place === null && ASKS_POSITION.test(question) && origins.length + hosts.length === 1;
  if (place !== null || position) intent = "rank";
  if (measure !== "per_income" && RATE.test(question)) {
    measure = "per_resident";
  }
  const rate = measure === "per_resident" || measure === "per_income";
  if (rate && (intent === "trend" || start !== null)) return refuse("not_understood", "I can’t show a rate changing over time yet. Ask for one year.");
  if (rate && intent === "total" && hosts.length !== 1) return refuse("not_understood", "I can only work out a rate for a country where people live now. Try naming one.");
  if (measure !== "change" && intent !== "trend") start = null;
  if (start !== null && start >= end) return refuse("not_understood", "The first year has to come before the last.");
  const since = data.reportedSince[group];
  if (end < since || (measure === "change" && start !== null && start < since)) {
    return refuse("year_out_of_range", `UNHCR's figures for this group start in ${since}.`);
  }

  // 5. Which side is listed.
  let by: Role | null = null;
  let subject: string | null = null;
  if (position) {
    by = hosts.length ? "host" : "origin";
    subject = hosts[0] ?? origins[0];
    origins.length = hosts.length = 0;
  } else if (intent === "rank") {
    by = raw.rank_by === "origin" || raw.rank_by === "host" ? raw.rank_by : origins.length ? "host" : "origin";
    if (rate) by = "host";
    // Listing hosts "in Chad" would only ever list Chad. The question is about the other side.
    if ((by === "host" ? hosts : origins).length) by = by === "host" ? "origin" : "host";
    if ((by === "host" ? hosts : origins).length || (rate && by !== "host")) return refuse("not_understood");
  } else if (intent === "compare") {
    by = hosts.length > 1 ? "host" : "origin";
    if ((by === "host" ? hosts : origins).length < 2) return refuse("not_understood", "A comparison needs at least two countries.");
  }
  if (rate && (by === "origin" || (subject !== null && by !== "host"))) return refuse("not_understood", "I can only work out a rate for a country where people live now.");

  if (rate) {
    const per = measure === "per_resident" ? "resident" : "income";
    const missing = [...hosts, ...(subject ? [subject] : [])].find((iso) => hostRate(data, iso, 1, end, per) === null);
    if (missing) return refuse("not_understood", `I don’t have ${per === "resident" ? "a population" : "an income"} figure for ${data.name(missing)} in ${end}, so I can’t work out a rate.`);
  }

  const also = alsoCounted({ group, origins, hosts, end }, question, data);
  const late = also.find((g) => data.reportedSince[g] > (start ?? data.from));
  if (late && start !== null && measure === "change") {
    return refuse("not_understood", `Most of these people were first counted separately in ${data.reportedSince[late]}. Ask for the change since ${data.reportedSince[late] + 1}.`);
  }
  if (late && intent === "trend") start = data.reportedSince[late];

  const limit = Math.min(Math.max(whole(raw.limit) ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  return {
    kind: "query",
    query: { intent, group, origins, hosts, by, measure, start, end, order: raw.order === "least" ? "least" : "most", limit: intent === "rank" ? limit : DEFAULT_LIMIT, also, place, subject },
  };
}
