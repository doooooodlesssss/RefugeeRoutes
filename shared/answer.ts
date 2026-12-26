// Runs a checked query and writes the answer. Every number in every sentence comes from here.
import { hostRate, hostRates, missedGroups, rank, RATE_FLOOR, type Dataset, type Filter, type Measure, type Role } from "./data.ts";
import type { Query, Reason } from "./query.ts";

export type Row = { iso: string | null; label: string; value: number; before?: number; after?: number; rank?: number };
export type Answer = { sentence: string; rows: Row[]; unit: "people" | "per 1,000 residents" | "per $1 of income"; notes: string[]; /** Which row the sentence is about. */ focus: number };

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

const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

export function runQuery(query: Query, data: Dataset): Answer {
  const { intent, group, origins, hosts, by, measure, start, end, order, limit, also, place, subject } = query;
  const filter: Filter = { origins, hosts };
  const { flow } = GROUP[group];
  // UNHCR keeps these groups apart, so nobody is in two of them and they can be added up.
  const groups: Measure[] = [group, ...also];
  const parts = groups.map((g) => ({ group: g, people: data.total(g, end, filter) })).filter((p) => p.people > 0);
  const palestine = also.includes("unrwa") && origins.length === 1 && origins[0] === "PSE";
  const people = !also.length ? GROUP[group].people : palestine ? "Palestine refugees" : "people";
  const total = (year: number) => groups.reduce((sum, g) => sum + data.total(g, year, filter), 0);
  const groupBy = (role: Role, year: number) => {
    const sums = new Map<string, number>();
    for (const g of groups) for (const [iso, n] of data.groupBy(role, g, year, filter)) sums.set(iso, (sums.get(iso) ?? 0) + n);
    return sums;
  };
  const name = (iso: string) => inSentence(data.name(iso));
  const names = (isos: string[]) => list(isos.map(name));
  const when = flow ? `during ${end}` : `at the end of ${end}`;
  const notes: string[] = [];

  // UNRWA only registers Palestine refugees, so "from" would repeat itself.
  const from = origins.length && group !== "unrwa" && !palestine ? ` from ${names(origins)}` : "";
  const verb = group === "idps" ? " in" : flow ? " who had been living in" : " living in";
  const living = hosts.length ? `${verb} ${names(hosts)}` : "";
  const who = `${people}${from}${living}`;
  const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

  const unit: Answer["unit"] = measure === "per_resident" ? "per 1,000 residents" : measure === "per_income" ? "per $1 of income" : "people";
  let sentence: string;
  let rows: Row[];
  let focus = 0;

  if (intent === "trend") {
    const points = data.trend(group, filter, start ?? data.from, end).map(({ year }) => ({ year, value: total(year) }));
    rows = points.map(({ year, value }) => ({ iso: null, label: String(year), value }));
    const first = points[0], last = points.at(-1)!;
    const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
    const direction = last.value === first.value ? "stayed at" : last.value > first.value ? "rose to" : "fell to";
    sentence = `${capital(who)} ${direction} ${formatNumber(last.value)} in ${last.year}, from ${formatNumber(first.value)} in ${first.year}. The highest count was ${formatNumber(peak.value)} in ${peak.year}.`;
  } else if (by) {
    const after = groupBy(by, end);
    const before = measure === "change" ? groupBy(by, start!) : null;
    const chosen = intent === "compare" ? (by === "host" ? hosts : origins) : null;
    let values: Map<string, number>;
    if (before) values = new Map([...new Set([...after.keys(), ...before.keys()])].map((iso) => [iso, (after.get(iso) ?? 0) - (before.get(iso) ?? 0)]));
    else if (measure === "count") values = after;
    else {
      const per = measure === "per_resident" ? "resident" : "income";
      values = chosen ? new Map(chosen.map((iso) => [iso, hostRate(data, iso, after.get(iso) ?? 0, end, per) ?? 0])) : hostRates(data, after, end, per);
    }
    // Unknown origin and stateless people aren’t countries, so they can’t be ranked as one.
    let entries = [...values].filter(([iso]) => iso !== "UNK" && iso !== "XXA");
    if (chosen) entries = chosen.map((iso) => [iso, values.get(iso) ?? 0]);
    const ranked = rank(entries, order);
    const at = subject ? ranked.findIndex((r) => r.iso === subject) : place ? place - 1 : 0;
    // Around a place far down the list, show its neighbours instead of everyone above it.
    const first = at >= 25 ? at - 4 : 0;
    focus = Math.max(at, 0) - first;
    rows = (chosen ? ranked : ranked.slice(first, Math.max(first + limit, at + 1))).map(({ iso, value }, i) => ({
      iso, label: data.name(iso), value, ...(place || subject ? { rank: first + i + 1 } : {}),
      ...(before ? { before: before.get(iso) ?? 0, after: after.get(iso) ?? 0 } : {}),
    }));
    const top = rows[0];
    const scope = by === "host" ? `${people}${from}` : `${people}${living}`;
    if (place || subject) {
      const row = at < 0 ? undefined : rows[focus];
      const figure = row && (before ? `${formatNumber(Math.abs(row.value))} ${row.value >= 0 ? "more" : "fewer"} than at the end of ${start}` : unit === "people" ? formatNumber(row.value) : `${formatNumber(row.value, unit)} ${unit === "per 1,000 residents" ? "for every 1,000 residents" : "for every $1 of income per person"}`);
      const list = `${by === "host" ? "hosting" : "origin"} countries ${order === "least" ? "with the fewest" : "by number of"} ${scope}${before ? ", ranked by change," : unit === "people" ? "" : unit === "per $1 of income" ? " for their income" : " for their size"}`;
      if (row) sentence = `${capital(name(row.iso!))} ranked ${nth(at + 1)} of ${ranked.length} ${list} ${when}: ${figure}.`;
      else if (subject) sentence = `${capital(name(subject))} isn’t in the list of ${list} ${when}${unit === "people" ? "" : `, which only has countries hosting at least ${formatNumber(RATE_FLOOR)} people`}.`;
      else sentence = `There is no ${nth(place!)} place: the list of ${list} ${when} has ${ranked.length}.`;
      if (!row) rows = [];
    } else if (!top) sentence = `The data has no ${scope} ${when}.`;
    else if (before) {
      const verb = top.value >= 0 ? "rose by" : "fell by";
      const where = by === "host" ? `in ${name(top.iso!)}` : `from ${name(top.iso!)}`;
      sentence = `The number of ${scope} ${verb} ${order === "least" ? "the least" : "the most"} ${where}: ${formatNumber(Math.abs(top.value))} ${top.value >= 0 ? "more" : "fewer"} at the end of ${end} than at the end of ${start}.`;
      if (order === "least" && top.value < 0) sentence = sentence.replace("the least", "the most");
    } else if (measure !== "count" && chosen) {
      sentence = `${capital(name(top.iso!))} had the ${order === "most" ? "higher" : "lower"} number of ${scope} for its ${unit === "per 1,000 residents" ? "size" : "income"} ${when}: ${formatNumber(top.value, unit)} ${unit === "per 1,000 residents" ? "for every 1,000 residents" : "for every $1 of income per person"}, against ${formatNumber(rows[1].value, unit)} for ${name(rows[1].iso!)}.`;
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
    const before = total(start!), after = total(end);
    rows = [{ iso: hosts[0] ?? origins[0] ?? null, label: capital(who), value: after - before, before, after }];
    sentence = `There were ${formatNumber(Math.abs(after - before))} ${after >= before ? "more" : "fewer"} ${who} at the end of ${end} than at the end of ${start}: ${formatNumber(after)}, against ${formatNumber(before)}.`;
  } else {
    const value = total(end);
    const iso = hosts[0] ?? origins[0] ?? null;
    const rowsFor = parts.map((p) => ({ iso: null, label: GROUP[p.group].label, value: p.people }));
    if (measure !== "count") {
      const per = measure === "per_resident" ? "resident" : "income";
      const rate = hostRate(data, hosts[0], value, end, per)!;
      rows = [{ iso, label: capital(who), value: rate }];
      const [base, residents] = [data.income(hosts[0], end), data.residents(hosts[0], end)];
      sentence = per === "resident"
        ? `${capital(name(hosts[0]))} had ${formatNumber(rate, unit)} ${people}${from} for every 1,000 residents ${when}: ${formatNumber(value)} ${people}, and a population of ${formatNumber(residents!)}.`
        : `${capital(name(hosts[0]))} had ${formatNumber(rate, unit)} ${people}${from} for every $1 of income per person ${when}: ${formatNumber(value)} ${people}, and an income of $${formatNumber(base!.value)} per person.`;
    } else if (also.length && parts.length === 1) {
      const only = parts[0].group;
      const whoOnly = `${GROUP[only].people}${only === "unrwa" ? "" : from}${living}`;
      rows = [{ iso, label: capital(whoOnly), value }];
      sentence = `There were ${formatNumber(value)} ${whoOnly} ${when}.`;
      notes.push(`UNHCR’s own refugee count for this is zero, so most refugee totals leave them out.`);
    } else {
      rows = [{ iso, label: capital(who), value }, ...(also.length ? rowsFor : [])];
      const split = [...parts].sort((a, b) => b.people - a.people).map((p) => `${formatNumber(p.people)} ${palestine && p.group === "refugees" ? "counted by UNHCR" : palestine && p.group === "unrwa" ? "registered with UNRWA" : GROUP[p.group].people}`);
      sentence = value ? `There were ${formatNumber(value)} ${who} ${when}${also.length ? `: ${list(split)}` : ""}.` : `The data has no ${who} ${when}.`;
    }
    const asylum = data.total("asylum", end, filter);
    if (group === "refugees" && measure === "count" && (origins.length || hosts.length) && asylum >= 1000 && asylum > value * 0.1) {
      notes.push(`Another ${formatNumber(asylum)} people were waiting for an asylum decision, and aren’t in this figure.`);
    }
  }

  if (also.length && parts.length > 1) notes.push(`This includes ${list(also.map((g) => GROUP[g].people))}. UNHCR counts them separately from refugees, so most refugee totals leave them out.`);
  const late = groups.find((g) => data.reportedSince[g] > data.from);
  if (intent === "trend" && late && start === data.reportedSince[late]) notes.push(`UNHCR first counted ${GROUP[late].people} separately in ${start}, so this starts there.`);
  if (measure === "change") notes.push("This is a change in how many people were counted, not how many arrived. Returns, births, deaths, new citizenships and corrected counts move it too.");
  if (group === "refugees") {
    for (const { group: missed, people: n } of missedGroups(data, filter, end)) {
      if (also.includes(missed)) continue;
      notes.push(`This leaves out ${formatNumber(n)} ${GROUP[missed].people}, who are counted separately.`);
    }
  }
  if (group === "stateless") notes.push("Some stateless people are also displaced, so don’t add this to the other groups.");
  if (measure === "per_income") notes.push("Income is World Bank GDP per person in US dollars, from the same year or up to three years earlier. Countries without it are left out.");
  if (intent === "rank" && (measure === "per_resident" || measure === "per_income")) notes.push("Only countries hosting at least 1,000 people are ranked.");
  return { sentence, rows, unit, notes, focus };
}

/** The row an answer is about: the country it names, or the last year of a trend. */
export const headline = (query: Query, { rows, focus }: Answer): Row | undefined => (query.intent === "trend" ? rows.at(-1) : rows[focus]);

/** Who counted the people in an answer, for quoting it. */
export function sourceOf({ group, also, measure }: Query, downloaded: string): string {
  const groups = [group, ...also];
  const who = [groups.some((g) => g !== "unrwa") && "UNHCR", groups.includes("unrwa") && "UNRWA"].filter(Boolean).join(" and ");
  const base = measure === "per_resident" ? " Population figures: World Bank." : measure === "per_income" ? " Income figures: World Bank." : "";
  return `${who} figures from the UNHCR Refugee Data Finder, downloaded on ${downloaded}.${base}`;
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
  return detail ?? messages[reason];
}
