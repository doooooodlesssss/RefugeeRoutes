// The dataset and the only code that adds up its numbers.
// The map, the question answers, the scorecard and the benchmark all read through here.

export const MEASURES = ["refugees", "asylum", "idps", "stateless", "oip", "ooc", "returnedRefugees", "returnedIdps", "unrwa"] as const;
export type Measure = (typeof MEASURES)[number];
export type Role = "origin" | "host";

export type Country = {
  iso: string;
  name: string;
  region: string | null;
  map: string | null;
  at: [number, number] | null;
};

export type RawDataset = {
  from: number;
  to: number;
  fetched: string;
  version: number;
  measures: string[];
  reportedSince: Record<string, number>;
  countries: Country[];
  /** [origin, host, measure, offset of the first year, value, value, ...] */
  series: number[][];
  residents: Record<string, (number | null)[]>;
  income: Record<string, (number | null)[]>;
};

export type Filter = { origins?: readonly string[]; hosts?: readonly string[] };
type Pair = { origin: string; host: string; start: number; values: number[] };

/** Only rank hosts with at least this many people, so a handful of people on a tiny island doesn't top the list. */
export const RATE_FLOOR = 1000;
/** Income figures can lag. Use one up to this many years old, and say which year it is. */
const INCOME_LAG = 3;

export class Dataset {
  readonly from: number;
  readonly to: number;
  readonly fetched: string;
  /** Which saved version of the figures this is. */
  readonly version: number;
  readonly countries: Map<string, Country>;
  readonly reportedSince: Record<Measure, number>;
  private readonly pairs = new Map<Measure, Pair[]>();
  private readonly byOrigin = new Map<string, Pair[]>();
  private readonly byHost = new Map<string, Pair[]>();
  protected readonly residentTable: RawDataset["residents"];
  protected readonly incomeTable: RawDataset["income"];

  constructor(raw: RawDataset) {
    this.from = raw.from;
    this.to = raw.to;
    this.fetched = raw.fetched;
    this.version = raw.version;
    this.countries = new Map(raw.countries.map((c) => [c.iso, c]));
    this.reportedSince = raw.reportedSince as Record<Measure, number>;
    this.residentTable = raw.residents;
    this.incomeTable = raw.income;
    const push = <K>(map: Map<K, Pair[]>, key: K, pair: Pair) => {
      const list = map.get(key);
      if (list) list.push(pair);
      else map.set(key, [pair]);
    };
    for (const [o, h, m, offset, ...values] of raw.series) {
      const measure = raw.measures[m] as Measure;
      const pair = { origin: raw.countries[o].iso, host: raw.countries[h].iso, start: raw.from + offset, values };
      push(this.pairs, measure, pair);
      push(this.byOrigin, `${measure}|${pair.origin}`, pair);
      push(this.byHost, `${measure}|${pair.host}`, pair);
    }
  }

  name(iso: string): string {
    return this.countries.get(iso)?.name ?? iso;
  }

  get years(): number[] {
    return Array.from({ length: this.to - this.from + 1 }, (_, i) => this.from + i);
  }

  private matching(measure: Measure, { origins, hosts }: Filter): Pair[] {
    if (origins?.length) {
      const found = origins.flatMap((o) => this.byOrigin.get(`${measure}|${o}`) ?? []);
      return hosts?.length ? found.filter((p) => hosts.includes(p.host)) : found;
    }
    if (hosts?.length) return hosts.flatMap((h) => this.byHost.get(`${measure}|${h}`) ?? []);
    return this.pairs.get(measure) ?? [];
  }

  total(measure: Measure, year: number, filter: Filter = {}): number {
    let sum = 0;
    for (const p of this.matching(measure, filter)) sum += p.values[year - p.start] ?? 0;
    return sum;
  }

  /** People counted for each country, on the side asked for. */
  groupBy(role: Role, measure: Measure, year: number, filter: Filter = {}): Map<string, number> {
    const sums = new Map<string, number>();
    for (const p of this.matching(measure, filter)) {
      const value = p.values[year - p.start] ?? 0;
      if (value) sums.set(p[role], (sums.get(p[role]) ?? 0) + value);
    }
    return sums;
  }

  trend(measure: Measure, filter: Filter = {}, from = this.from, to = this.to): { year: number; value: number }[] {
    return this.years
      .filter((y) => y >= Math.max(from, this.reportedSince[measure]) && y <= to)
      .map((year) => ({ year, value: this.total(measure, year, filter) }));
  }

  residents(iso: string, year: number): number | null {
    return this.residentTable[iso]?.[year - this.from] ?? null;
  }

  /** Income per person in US dollars, with the year it is from. */
  income(iso: string, year: number): { value: number; year: number } | null {
    for (let y = year; y >= Math.max(this.from, year - INCOME_LAG); y--) {
      const value = this.incomeTable[iso]?.[y - this.from];
      if (value) return { value, year: y };
    }
    return null;
  }
}

/** Groups counted apart from refugees. Leaving them out is the gap this project is about. */
export type Missed = "oip" | "unrwa";

/** The ones big enough to change the picture for these countries. */
export function missedGroups(data: Dataset, filter: Filter, year: number): { group: Missed; people: number }[] {
  const refugees = data.total("refugees", year, filter);
  return (["oip", "unrwa"] as const)
    .map((group) => ({ group, people: data.total(group, year, filter) }))
    .filter(({ people }) => people >= 1000 && people > refugees * 0.1);
}

export type Ranked = { iso: string; value: number };

export function rank(values: Iterable<[string, number]>, order: "most" | "least" = "most"): Ranked[] {
  const sign = order === "most" ? -1 : 1;
  return [...values]
    .map(([iso, value]) => ({ iso, value }))
    .sort((a, b) => sign * (a.value - b.value) || a.iso.localeCompare(b.iso));
}

/** One country's rate, or null when there is no population or income to divide by. */
export function hostRate(data: Dataset, iso: string, people: number, year: number, per: "resident" | "income"): number | null {
  const base = per === "resident" ? data.residents(iso, year) : data.income(iso, year)?.value;
  return base ? (per === "resident" ? (people / base) * 1000 : people / base) : null;
}

/** People hosted for every 1,000 residents, or for every $1 of income per person. */
export function hostRates(data: Dataset, hosted: Map<string, number>, year: number, per: "resident" | "income"): Map<string, number> {
  const rates = new Map<string, number>();
  for (const [iso, people] of hosted) {
    if (people < RATE_FLOOR) continue;
    const rate = hostRate(data, iso, people, year, per);
    if (rate !== null) rates.set(iso, rate);
  }
  return rates;
}
