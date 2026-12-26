// Turns common questions into a query without a model. It keeps the site working when the
// free AI allowance runs out, and it is a second baseline on the scorecard.
import type { Measure } from "./data.ts";
import type { CountryNames } from "./names.ts";
import { askedPlace, type RawQuery, type Reason } from "./query.ts";

const REFUSALS: [Reason, RegExp][] = [
  ["route", /\b(routes?|paths?|travel\w*|journey|cross(ed|ing)?s? (the|into)|boats?|smuggl\w*|mediterranean|darien)\b/i],
  ["arrivals", /\b(arriv\w+|came (in)?to|entered|new refugees|cross(ed|ings?))\b/i],
  ["inside_country", /\b(camps?|cit(y|ies)|provinces?|states? of (texas|california)|regions?|districts?|towns?|border|london|berlin|paris|cox'?s bazar|darfur|gaza|dadaab|za'?atari)\b/i],
  ["person", /\b(child(ren)?|kids|women|men|girls|boys|male|female|ages?|aged|elderly|religio\w+|muslims?|christians?|ethnic\w*|rohingya|kurds?|kurdish|yazidis?|names? of)\b/i],
  ["opinion", /\b(why|should|better|worse|best|worst|fair|deserve|dangerous|crime|criminals?|blame|cause[ds]?|burden on|good|bad)\b/i],
  ["not_in_data", /\b(weather|gdp|cost|budget|funding|donat\w+|migrants?|immigrants?|tourists?|visas?|deport\w*|deaths?|died|education|jobs?|spend\w*|resettle\w*)\b/i],
];

const GROUPS: [Measure, RegExp][] = [
  ["returnedIdps", /\b(internally displaced|idps?).*\breturn\w*|\breturn\w*.*\b(internally displaced|idps?)\b/i],
  ["returnedRefugees", /\b(return(ed|ees|ing)?|went (back|home)|go(ne)? (back|home))\b/i],
  ["unrwa", /\bunrwa\b/i],
  ["oip", /\b(other people|others?) in need of (international )?protection\b|\bneed(ing)? (international )?protection\b|\bin need of international protection\b|\boips?\b/i],
  ["asylum", /\basylum[- ]?(seekers?|claims?|applica\w+|cases)|\b(seeking|waiting for|claiming) asylum\b/i],
  ["idps", /\b(internally displaced|idps?|internal displacement|displaced (inside|within|internally))\b/i],
  ["stateless", /\bstateless(ness)?\b/i],
];

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const HOST_VERB = /\b(host(s|ed|ing)?|took in|take in|taken in|taking in|shelter(s|ed|ing)?|receiv(e|ed|es|ing)|accept(s|ed|ing)?|hous(e|ed|es|ing)|welcom(e|ed|es|ing)|have|has|had|live|lives|living|lived|end(ed)? up|go|went|gone|flee to|fled to|settled?)\b/i;

export function rulesQuery(question: string, names: CountryNames, latest: number): RawQuery {
  const base: RawQuery = { intent: "total", group: "refugees", from: [], living_in: [], rank_by: null, measure: "count", start_year: null, end_year: null, order: "most", limit: null, reason: null };
  const q = question.trim();
  for (const [reason, pattern] of REFUSALS) if (pattern.test(q)) return { ...base, intent: "refuse", reason };

  const group = GROUPS.find(([, pattern]) => pattern.test(q))?.[0] ?? "refugees";
  const mentions = names.find(q);
  if (!mentions.length && group === "refugees" && !/\b(refugees?|displaced|people|fled|hosts?|hosting|countries)\b/i.test(q)) {
    return { ...base, intent: "refuse", reason: "not_in_data" };
  }

  // The rules only answer a question when they know every word in it.
  if (names.unknown(q, true).length) return { ...base, intent: "refuse", reason: "not_understood" };

  const perResident = /\bper (person|capita|resident|head|1,?000)|\b(for|to|by|relative to|compared (to|with)|given) (its|their|the)?\s*(size|population|residents)\b|\bfor every\b|\bper-capita\b/i.test(q);
  const from: string[] = [], livingIn: string[] = [];
  let previous: string[] | null = null;
  let previousEnd = 0;
  for (const m of mentions) {
    const before = q.slice(0, m.start), after = q.slice(m.end);
    const joined = previous && /^\s*(,|and|or|,\s*and|vs\.?|versus|with|than|&|to)\s*(in |the |from )?$/i.test(q.slice(previousEnd, m.start));
    let side: string[];
    if (/\b(from|fled|fleeing|left|leaving|flee|escaped|out of)\s+(the )?$/i.test(before)) side = from;
    else if (/\b(in|to|into|inside|within|by|across|hosted by)\s+(the )?$/i.test(before) && !(joined && /\bto\s+$/i.test(before))) side = livingIn;
    else if (joined) side = previous!;
    else if (m.people || (!perResident && /^\s+refugees\b/i.test(after))) side = from;
    else if (new RegExp(`^('s)?\\s*(currently |also )?${HOST_VERB.source}`, "i").test(after) || /\b(did|does|do|has|is|was)\s+(the )?$/i.test(before)) side = livingIn;
    else side = group === "idps" || group === "returnedIdps" || group === "stateless" ? livingIn : /'s\s+refugees/i.test(after) ? from : livingIn;
    if (group === "returnedRefugees" && side === livingIn && /\b(to|in)\s+(the )?$/i.test(before)) side = from;
    side.push(m.text);
    previous = side;
    previousEnd = m.end;
  }

  const years = [...q.matchAll(/\b(\d{4})\b/g)].map((m) => Number(m[1]));
  const span = q.match(/\b(?:last|past) (\w+) years\b/i);
  const spanYears = span ? (NUMBER_WORDS[span[1].toLowerCase()] ?? Number(span[1])) : NaN;
  let start = years.length > 1 ? Math.min(...years) : null;
  let end = years.length ? Math.max(...years) : null;
  if (years.length === 1 && /\b(since|from|after)\s+(the (start|beginning) of )?\d{4}/i.test(q)) [start, end] = [years[0], null];
  if (Number.isInteger(spanYears)) [start, end] = [latest - spanYears, null];
  if (/\blast year\b/i.test(q) && !years.length) end = latest;

  const perIncome = /\b(income|wealth|gdp|rich|money)\b/i.test(q);
  const changed = /\b(change[ds]?|gr[eo]w\w*|growth|increase[ds]?|decrease[ds]?|r[io]se|risen|fall|fell|fallen|drop\w*|gain\w*|jump\w*)\b/i.test(q);
  const trend = /\b(trend|over time|over the years|each year|every year|year by year|history|historical\w*|by year|timeline)\b/i.test(q) || (/\bhow (has|have|did)\b/i.test(q) && changed);
  const asksWhich = /\b(which|what|top|list|rank\w*|where|who|biggest|largest|most|highest|fewest|smallest|least|lowest)\b/i.test(q);
  const superlative = /\b(most|top|biggest|largest|highest|main|fewest|smallest|least|lowest|rank\w*|list)\b/i.test(q) || askedPlace(q) !== null;
  const compare = /\b(compare|vs\.?|versus|more .* or|or|than|between)\b/i.test(q) && (from.length > 1 || livingIn.length > 1);

  const order = /\b(fewest|smallest|least|lowest)\b|\b(fell|dropped|decreased|fallen) (the )?most\b/i.test(q) ? "least" : "most";
  const count = q.match(/\b(?:top|first)\s+(\d+|\w+)\b/i)?.[1] ?? q.match(/\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\s+(?:biggest|largest|main|countries|hosts|origins)\b/i)?.[1];
  const limit = count ? (NUMBER_WORDS[count.toLowerCase()] ?? (Number(count) || null)) : null;

  const result: RawQuery = { ...base, group, from, living_in: livingIn, start_year: start, end_year: end, order, limit };
  if (trend && !(asksWhich && superlative)) return { ...result, intent: "trend" };
  if (compare) return { ...result, intent: "compare", measure: perResident ? "per_resident" : perIncome ? "per_income" : start !== null && (changed || years.length > 1) ? "change" : "count" };

  const listsHosts = /\b(which|what|top|the)\b[^?]*\b(countr(y|ies)|nations?|places?|hosts?)\b[^?]*\b(host(s|ed|ing)?|took in|take in|taken in|shelter\w*|receiv\w+|accept\w*|have|has|had|carr\w+|home to)\b/i.test(q)
    || /\bwhere (do|did|are|have|were)\b(?!.*\bcome from\b)/i.test(q) || /\b(hosts?|host countries|hosting)\b/i.test(q) || perResident || perIncome;
  const listsOrigins = /\b(come|came|coming|are|were|is) from\b\s*(\?|$|in \d{4})/i.test(q) || /\borigins?\b|\bnationalit(y|ies)\b/i.test(q) || /\b(which|what)\b.*\b(countr(y|ies)|people)\b.*\b(produce\w*|left|fled|flee|lost)\b/i.test(q);
  if (asksWhich && !(from.length && livingIn.length)) {
    let rankBy: "origin" | "host" | null = null;
    if (livingIn.length) rankBy = "origin";
    else if (from.length) rankBy = "host";
    else if (listsOrigins || group === "returnedRefugees" || group === "returnedIdps") rankBy = "origin";
    else if (listsHosts || superlative) rankBy = "host";
    const wantsList = superlative || /\b(which|where|who)\b/i.test(q) || (listsOrigins && /\bwhat\b/i.test(q));
    if (rankBy && wantsList) {
      return { ...result, intent: "rank", rank_by: rankBy, measure: perResident ? "per_resident" : perIncome ? "per_income" : start !== null ? "change" : "count" };
    }
  }
  return { ...result, measure: perResident ? "per_resident" : perIncome ? "per_income" : start !== null ? "change" : "count" };
}
