// Runs a checked query and writes the answer. Every number in every sentence comes from here.
import { hostRates, rank, type Dataset, type Filter, type Measure } from "./data.ts";
import type { Query, Reason } from "./query.ts";

export type Row = { iso: string | null; label: string; value: number; before?: number; after?: number };
export type Answer = { sentence: string; rows: Row[]; unit: "people" | "per 1,000 residents" | "per $1 of income"; notes: string[] };

export const GROUP: Record<Measure, { label: string; people: string; flow?: true }> = {
  refugees: { label: "Refugees", people: "refugees" },
  asylum: { label: "Asylum seekers", people: "asylum seekers" },
  idps: { label: "Displaced inside their country", people: "people displaced inside their own country" },
  stateless: { label: "Stateless people", people: "stateless people" },
  oip: { label: "Others needing protection", people: "other people in need of international protection" },
  ooc: { label: "Others of concern", people: "others of concern to UNHCR" },
  returnedRefugees: { label: "Refugees who returned", people: "returned refugees", flow: true },
  returnedIdps: { label: "Displaced people who returned", people: "returned displaced people", flow: true },
  unrwa: { label: "Palestine refugees under UNRWA", people: "Palestine refugees registered with UNRWA" },
};

const whole = new Intl.NumberFormat("en");
export const formatNumber = (n: number, unit: Answer["unit"] = "people") =>
  unit === "people" ? whole.format(Math.round(n)) : n.toLocaleString("en", { maximumFractionDigits: n < 10 ? 1 : 0 });

const list = (names: string[]) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const THE = /^(United|Netherlands|Philippines|Central African|Republic of|Dominican Rep|Gambia|Bahamas|State of|Maldives|Marshall|Solomon|Cayman|British Virgin|Turks)/;
export const inSentence = (name: string) => (THE.test(name) ? `the ${name}` : name);

/** Groups the refugee count leaves out, when they are big enough to change the picture. */
export function blindSpots(data: Dataset, filter: Filter, year: number): { group: "oip" | "unrwa"; people: number }[] {
  const refugees = data.total("refugees", year, filter);
  return (["oip", "unrwa"] as const)
    .map((group) => ({ group, people: data.total(group, year, filter) }))
    .filter(({ people }) => people >= 1000 && people > refugees * 0.1);
}

export function runQuery(query: Query, data: Dataset): Answer {
  const { intent, group, origins, hosts, by, measure, start, end, order, limit } = query;
  const filter: Filter = { origins, hosts };
  const { people, flow } = GROUP[group];
  const name = (iso: string) => inSentence(data.name(iso));
  const names = (isos: string[]) => list(isos.map(name));
  const when = flow ? `during ${end}` : `at the end of ${end}`;
  const notes: string[] = [];

  // UNRWA only registers Palestine refugees, so "from" would repeat itself.
  const from = origins.length && group !== "unrwa" ? ` from ${names(origins)}` : "";
  const place = group === "idps" ? " in" : flow ? " who had been living in" : " living in";
  const living = hosts.length ? `${place} ${names(hosts)}` : "";
  const who = `${people}${from}${living}`;
  const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

  const unit: Answer["unit"] = measure === "per_resident" ? "per 1,000 residents" : measure === "per_income" ? "per $1 of income" : "people";
  let sentence: string;
  let rows: Row[];

  if (intent === "trend") {
    const points = data.trend(group, filter, start ?? data.from, end);
    rows = points.map(({ year, value }) => ({ iso: null, label: String(year), value }));
    const first = points[0], last = points.at(-1)!;
    const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
    const direction = last.value === first.value ? "stayed at" : last.value > first.value ? "rose to" : "fell to";
    sentence = `${capital(who)} ${direction} ${formatNumber(last.value)} in ${last.year}, from ${formatNumber(first.value)} in ${first.year}. The highest count was ${formatNumber(peak.value)} in ${peak.year}.`;
  } else if (by) {
    const after = data.groupBy(by, group, end, filter);
    const before = measure === "change" ? data.groupBy(by, group, start!, filter) : null;
    const chosen = intent === "compare" ? (by === "host" ? hosts : origins) : null;
    let values: Map<string, number>;
    if (before) values = new Map([...new Set([...after.keys(), ...before.keys()])].map((iso) => [iso, (after.get(iso) ?? 0) - (before.get(iso) ?? 0)]));
    else if (measure === "count") values = after;
    else values = hostRates(data, after, end, measure === "per_resident" ? "resident" : "income");
    // Unknown origin and stateless people aren’t countries, so they can’t be ranked as one.
    let entries = [...values].filter(([iso]) => iso !== "UNK" && iso !== "XXA");
    if (chosen) entries = chosen.map((iso) => [iso, values.get(iso) ?? 0]);
    const ranked = rank(entries, order);
    rows = (chosen ? ranked : ranked.slice(0, limit)).map(({ iso, value }) => ({
      iso, label: data.name(iso), value,
      ...(before ? { before: before.get(iso) ?? 0, after: after.get(iso) ?? 0 } : {}),
    }));
    const top = rows[0];
    const scope = by === "host" ? `${people}${from}` : `${people}${living}`;
    if (!top) sentence = `The data has no ${scope} ${when}.`;
    else if (before) {
      const verb = top.value >= 0 ? "rose by" : "fell by";
      const where = by === "host" ? `in ${name(top.iso!)}` : `from ${name(top.iso!)}`;
      sentence = `The number of ${scope} ${verb} ${order === "least" ? "the least" : "the most"} ${where}: ${formatNumber(Math.abs(top.value))} ${top.value >= 0 ? "more" : "fewer"} at the end of ${end} than at the end of ${start}.`;
      if (order === "least" && top.value < 0) sentence = sentence.replace("the least", "the most");
    } else if (measure !== "count") {
      sentence = measure === "per_resident"
        ? `${capital(name(top.iso!))} hosted the ${order} ${scope} for its population ${when}: ${formatNumber(top.value, unit)} for every 1,000 residents.`
        : `${capital(name(top.iso!))} hosted the ${order} ${scope} for its income ${when}: ${formatNumber(top.value, unit)} for every $1 of income per person.`;
    } else if (chosen) {
      const second = rows[1];
      sentence = `${capital(name(top.iso!))} had ${order === "most" ? "more" : "fewer"} ${scope} ${when}: ${formatNumber(top.value)}, against ${formatNumber(second.value)} for ${name(second.iso!)}.`;
      if (rows.length > 2) sentence = `${capital(name(top.iso!))} had the ${order} ${scope} ${when}, with ${formatNumber(top.value)}.`;
    } else if (by === "host") {
      sentence = `${capital(name(top.iso!))} had the ${order === "most" ? "largest" : "smallest"} number of ${scope} ${when}: ${formatNumber(top.value)}.`;
    } else {
      sentence = `The ${order === "most" ? "largest" : "smallest"} group of ${scope} ${when} came from ${name(top.iso!)}: ${formatNumber(top.value)}.`;
    }
  } else if (measure === "change") {
    const before = data.total(group, start!, filter), after = data.total(group, end, filter);
    rows = [{ iso: hosts[0] ?? origins[0] ?? null, label: capital(who), value: after - before, before, after }];
    sentence = `There were ${formatNumber(Math.abs(after - before))} ${after >= before ? "more" : "fewer"} ${who} at the end of ${end} than at the end of ${start}: ${formatNumber(after)}, against ${formatNumber(before)}.`;
  } else {
    const value = data.total(group, end, filter);
    rows = [{ iso: hosts[0] ?? origins[0] ?? null, label: capital(who), value }];
    sentence = value ? `There were ${formatNumber(value)} ${who} ${when}.` : `The data has no ${who} ${when}.`;
  }

  if (measure === "change") notes.push("This is a change in how many people were counted, not how many arrived. Returns, births, deaths, new citizenships and corrected counts move it too.");
  if (group === "refugees") {
    for (const { group: missed, people: n } of blindSpots(data, filter, end)) {
      notes.push(`This leaves out ${formatNumber(n)} ${GROUP[missed].people}, who are counted separately.`);
    }
  }
  if (group === "stateless") notes.push("Some stateless people are also displaced, so don’t add this to the other groups.");
  if (measure === "per_income") notes.push("Income is World Bank GDP per person in US dollars, from the same year or up to three years earlier. Countries without it are left out.");
  if (measure === "per_resident" || measure === "per_income") notes.push("Only countries hosting at least 1,000 people are ranked.");
  return { sentence, rows, unit, notes };
}

export function explainRefusal(reason: Reason, data: Dataset, detail?: string): string {
  const messages: Record<Reason, string> = {
    forecast: "I can’t say what will happen. I tested simple forecasts, and they missed every sudden crisis.",
    arrivals: "This data counts how many people were living somewhere at the end of each year. It doesn’t count arrivals. Ask how the number changed instead.",
    route: "This data has where people came from and where they live now. It doesn’t have the way they travelled.",
    inside_country: "This data stops at country level. It has no cities, camps or border crossings.",
    person: "This version has no ages, genders, religions or ethnic groups, only countries and years.",
    opinion: "I can give you the counts, but not reasons or opinions.",
    not_in_data: "That isn’t in this data. It covers refugees and other displaced people, by country and year.",
    year_out_of_range: `This data runs from ${data.from} to ${data.to}.`,
    not_understood: "I couldn’t turn that into a query I trust. Try naming a country and a year.",
  };
  return detail && reason === "year_out_of_range" ? detail : messages[reason];
}
