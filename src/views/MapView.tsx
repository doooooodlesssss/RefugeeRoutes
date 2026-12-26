import { useCallback, useMemo, useState } from "react";
import { GROUP, inSentence, type Answer } from "../../shared/answer.ts";
import { rank, type Dataset, type Filter, type Measure, type Role } from "../../shared/data.ts";
import type { CountryNames } from "../../shared/names.ts";
import type { Query } from "../../shared/query.ts";
import { AskBar } from "../components/AskBar.tsx";
import { Timeline } from "../components/Timeline.tsx";
import { WorldMap, type Layer } from "../components/WorldMap.tsx";
import { rounded, whole } from "../format.ts";
import type { SetState, State } from "../state.ts";

const TONES: [Measure, Layer["tone"]][] = [["oip", "oip"], ["unrwa", "unrwa"]];
const CHOICES: Measure[] = ["refugees", "asylum", "idps", "stateless", "ooc", "returnedRefugees", "returnedIdps"];
const SHORT_LIST = 10;

type Props = { data: Dataset; names: CountryNames; state: State; change: SetState };

export function MapView({ data, names, state, change }: Props) {
  const { country, by, group, year, hidden, question } = state;
  const [marked, setMarked] = useState<string[]>([]);
  // Only the refugee count has a blind spot to show. Other groups are drawn on their own.
  const canReveal = group === "refugees";
  const revealed = canReveal && hidden;

  const filter = useMemo<Filter>(() => (!country ? {} : by === "host" ? { origins: [country] } : { hosts: [country] }), [country, by]);
  const allLayers = useMemo(() => [[group, "seen"] as const, ...(canReveal ? TONES.filter(([g]) => data.trend(g, filter).some((p) => p.value > 0)) : [])], [group, canReveal, data, filter]);
  const groups = useMemo(() => (revealed ? allLayers : allLayers.slice(0, 1)), [allLayers, revealed]);
  const layers = useMemo<Layer[]>(() => groups.map(([g, tone]) => ({ group: g, tone, values: data.groupBy(by, g, year, filter) })), [groups, data, by, year, filter]);
  const lines = useMemo(() => groups.map(([g, tone]) => ({ group: g, tone, points: data.trend(g, filter) })), [groups, data, filter]);
  // Sized for every year and both states of the switch, so a bigger circle always means more people.
  const largest = useMemo(() => Math.max(1, ...allLayers.flatMap(([g]) => data.years.flatMap((y) => [...data.groupBy(by, g, y, filter).values()]))), [allLayers, data, by, filter]);

  const seen = data.total(group, year, filter);
  const missing = canReveal ? TONES.map(([g]) => ({ group: g, people: data.total(g, year, filter) })).filter((m) => m.people > 0) : [];
  const missingTotal = missing.reduce((sum, m) => sum + m.people, 0);

  // The country whose circle is most misleading while the switch is off.
  const callout = useMemo(() => {
    if (!canReveal || by !== "host") return null;
    const [top] = rank(data.groupBy("host", "oip", year, filter));
    return top && top.value > 10 * data.total("refugees", year, { ...filter, hosts: [top.iso] }) ? top.iso : null;
  }, [data, canReveal, by, year, filter]);

  const onYear = useCallback((y: number) => change({ year: y }), [change]);
  const pick = useCallback((iso: string) => { setMarked([]); change({ country: iso, by: by === "host" ? "origin" : "host", question: "" }); }, [change, by]);
  const onQuery = useCallback((q: Query, answer: Answer) => {
    const missed = q.also.length > 0 || answer.notes.some((n) => n.startsWith("This leaves out"));
    const group = q.group === "oip" || q.group === "unrwa" ? "refugees" : q.group;
    const by: Role = q.by ?? (q.origins.length ? "host" : q.hosts.length ? "origin" : "host");
    const chosen = by === "host" ? q.origins : q.hosts;
    const other = by === "host" ? q.hosts : q.origins;
    setMarked(other.length ? other : q.by && answer.rows[answer.focus]?.iso ? [answer.rows[answer.focus].iso!] : []);
    change({ group, by, country: chosen.length === 1 ? chosen[0] : null, year: q.end, ...(missed || group !== q.group ? { hidden: true } : {}) });
  }, [change]);

  const place = country ? inSentence(data.name(country)) : "";
  const { people, flow } = GROUP[group];
  const when = flow ? `during ${year}` : `at the end of ${year}`;
  const where = !country ? "" : by === "host" ? ` from ${place}` : ` living in ${place}`;
  const headline = revealed && missingTotal ? `${rounded(seen + missingTotal)} people, not ${rounded(seen)}`
    : !country && missingTotal > 0 ? `This map is missing ${rounded(missingTotal)} people`
    : `${rounded(seen)} ${people}${where}`;

  return (
    <>
      <AskBar data={data} names={names} question={question} onQuery={onQuery} onAsk={(q) => { if (!q) setMarked([]); change({ question: q }); }} />

      <div className="headline">
        <div>
          <h1>{headline}</h1>
          <p className="lead">
            {revealed && missingTotal > 0
              ? <>{whole(seen)} refugees{where} {when}, plus {missing.map((m, i) => <span key={m.group}>{i > 0 && " and "}{whole(m.people)} {GROUP[m.group].people}</span>)}. UNHCR counts each group separately.</>
              : missingTotal > 0
              ? <>{country ? <>That’s the usual refugee count {when}. It leaves out {whole(missingTotal)} people whom UNHCR lists under other names.</> : <>It shows the usual count, {rounded(seen)} refugees {when}. Others are counted under different names, like {callout === "COL" ? "most Venezuelans in Colombia" : "Palestine refugees under UNRWA"}.</>}</>
              : <>{whole(seen)} people {when}.{canReveal && year < data.reportedSince.oip && ` UNHCR only began listing other people in need of protection in ${data.reportedSince.oip}.`}</>}
          </p>
        </div>
        {canReveal && (
          <label className="switch">
            <input type="checkbox" role="switch" checked={hidden} onChange={(e) => change({ hidden: e.target.checked })} />
            <span>Show who’s missing</span>
          </label>
        )}
      </div>

      <div className="controls">
        <label>Country
          <select value={country ?? ""} onChange={(e) => { setMarked([]); change({ country: e.target.value || null, question: "" }); }}>
            <option value="">The whole world</option>
            {[...data.countries.values()].filter((c) => c.at).sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.iso} value={c.iso}>{c.name}</option>)}
          </select>
        </label>
        <label>Group
          <select value={group} onChange={(e) => change({ group: e.target.value as Measure, question: "" })}>
            {CHOICES.map((g) => <option key={g} value={g}>{GROUP[g].label}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>Show</legend>
          {(["host", "origin"] as const).map((side) => (
            <label key={side}><input type="radio" name="by" checked={by === side} onChange={() => { setMarked([]); change({ by: side, question: "" }); }} />
              <span>{side === "host" ? (country ? `Where people from ${place} live` : "Where people live") : country ? `Where people in ${place} are from` : "Where people are from"}</span></label>
          ))}
        </fieldset>
      </div>

      <div className="stage">
        <section className="sheet" aria-label="Map">
          <WorldMap data={data} layers={layers} largest={largest} selected={country} marked={marked} callout={callout} onPick={pick}
            label={`World map. ${headline}, ${when}. The table beside it has the same figures.`} />
          <Timeline lines={lines} from={data.from} to={data.to} year={year} onYear={onYear} />
        </section>
        <Ranking data={data} layers={layers} by={by} country={country} group={group} year={year} filter={filter} onPick={pick} />
      </div>
    </>
  );
}

function Ranking({ data, layers, by, country, group, year, filter, onPick }: { data: Dataset; layers: Layer[]; by: Role; country: string | null; group: Measure; year: number; filter: Filter; onPick: (iso: string) => void }) {
  const [all, setAll] = useState(false);
  const totals = new Map<string, number>();
  for (const { values } of layers) for (const [iso, n] of values) totals.set(iso, (totals.get(iso) ?? 0) + n);
  const rows = rank(totals);
  const shown = all ? rows : rows.slice(0, SHORT_LIST);
  const top = rows[0]?.value ?? 1;
  const title = by === "host" ? "Living in" : "From";
  return (
    <section className="ranking" aria-label="Table of the same figures">
      <table>
        <caption className="visually-hidden">{GROUP[group].label} at the end of {year}, by country</caption>
        <thead><tr><th scope="col">{title}</th><th scope="col" className="num">People, {year}</th></tr></thead>
        <tbody>
          {shown.map(({ iso, value }) => (
            <tr key={iso}>
              <th scope="row">
                {data.countries.get(iso)?.at ? <button type="button" className="link" onClick={() => onPick(iso)}>{data.name(iso)}</button> : data.name(iso)}
                <span className="bar" aria-hidden="true">{layers.map(({ tone, values }) => { const n = values.get(iso) ?? 0; return n > 0 && <i key={tone} className={`fill-${tone}`} style={{ flexBasis: `${(n / top) * 100}%` }} />; })}</span>
              </th>
              <td className="num">{whole(value)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={2}>No one was counted here in {year}. Try another year or group.</td></tr>}
        </tbody>
      </table>
      {rows.length > SHORT_LIST && <button type="button" className="btn" onClick={() => setAll(!all)}>{all ? "Show the top 10" : `Show all ${rows.length}`}</button>}
      {!country && <Pairs data={data} group={group} year={year} filter={filter} />}
    </section>
  );
}

function Pairs({ data, group, year, filter }: { data: Dataset; group: Measure; year: number; filter: Filter }) {
  const pairs = useMemo(() => {
    if (group === "idps" || group === "returnedIdps") return [];
    const list: { origin: string; host: string; value: number }[] = [];
    for (const host of data.groupBy("host", group, year, filter).keys()) {
      for (const [origin, value] of data.groupBy("origin", group, year, { hosts: [host] })) if (data.countries.get(origin)?.at) list.push({ origin, host, value });
    }
    return list.sort((a, b) => b.value - a.value).slice(0, 8);
  }, [data, group, year, filter]);
  if (!pairs.length) return null;
  return (
    <details className="pairs">
      <summary>Largest country pairs</summary>
      <table>
        <thead><tr><th scope="col">From</th><th scope="col">Living in</th><th scope="col" className="num">People</th></tr></thead>
        <tbody>{pairs.map((p) => <tr key={p.origin + p.host}><td>{data.name(p.origin)}</td><td>{data.name(p.host)}</td><td className="num">{whole(p.value)}</td></tr>)}</tbody>
      </table>
    </details>
  );
}
