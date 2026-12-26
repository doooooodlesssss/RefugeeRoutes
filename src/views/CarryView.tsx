import { useMemo, useState } from "react";
import { formatNumber, inSentence, type Answer } from "../../shared/answer.ts";
import { hostRates, rank, RATE_FLOOR, type Dataset, type Measure } from "../../shared/data.ts";
import type { SetState, State } from "../state.ts";

const PLACES = 10, ROW = 44;

export function CarryView({ data, state: { year, hidden }, change }: { data: Dataset; state: State; change: SetState }) {
  const [active, setActive] = useState<string | null>(null);
  const lists = useMemo(() => {
    const groups: Measure[] = hidden ? ["refugees", "oip", "unrwa"] : ["refugees"];
    const people = new Map<string, number>();
    for (const g of groups) for (const [iso, n] of data.groupBy("host", g, year)) people.set(iso, (people.get(iso) ?? 0) + n);
    return ([
      ["By number of people", "people", people],
      ["For its population", "per 1,000 residents", hostRates(data, people, year, "resident")],
      ["For its income", "per $1 of income", hostRates(data, people, year, "income")],
    ] as [string, Answer["unit"], Map<string, number>][]).map(([title, unit, values]) => ({ title, unit, rows: rank(values).slice(0, PLACES) }));
  }, [data, year, hidden]);

  const [byPeople, byResidents] = lists;
  const first = byPeople.rows[0], heaviest = byResidents.rows[0];
  const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
  const name = (iso: string) => capital(inSentence(data.name(iso)));
  const everywhere = byPeople.rows.map((r) => r.iso).filter((iso) => lists.every((l) => l.rows.some((r) => r.iso === iso)));
  const highlighted = active ?? everywhere[0] ?? heaviest.iso;
  const headline = first.iso === heaviest.iso ? `${name(first.iso)} hosts the most, however you count` : `${name(first.iso)} hosts the most. ${name(heaviest.iso)} hosts the most for its size.`;

  return (
    <>
      <div className="headline">
        <div>
          <h1>{headline}</h1>
          <p className="lead">{name(heaviest.iso)} hosted {formatNumber(heaviest.value, "per 1,000 residents")} {hidden ? "people" : "refugees"} for every 1,000 residents at the end of {year}. {everywhere.length === 1 ? `Only ${inSentence(data.name(everywhere[0]))} is in all three lists.` : "Choose a country to follow it across."}</p>
        </div>
        <label className="switch"><input type="checkbox" role="switch" checked={hidden} onChange={(e) => change({ hidden: e.target.checked })} /><span>Show who’s missing</span></label>
      </div>
      <div className="controls">
        <label>Year<select value={year} onChange={(e) => change({ year: Number(e.target.value) })}>{[...data.years].reverse().map((y) => <option key={y}>{y}</option>)}</select></label>
      </div>
      <div className="carry sheet" onPointerLeave={() => setActive(null)}>
        {lists.map(({ title, unit, rows }, i) => (
          <section key={title} className="carry-list">
            <h2>{title}</h2>
            <p className="unit">{unit === "people" ? "People hosted" : unit === "per $1 of income" ? "People for every $1 of yearly income per person" : "People for every 1,000 residents"}</p>
            <ol>
              {rows.map(({ iso, value }) => (
                <li key={iso}><button type="button" className="carry-row" aria-pressed={highlighted === iso} onPointerEnter={() => setActive(iso)} onFocus={() => setActive(iso)} onClick={() => setActive(iso)}>
                  <span>{data.name(iso)}</span><span className="num">{formatNumber(value, unit)}</span>
                </button></li>
              ))}
            </ol>
            {i < lists.length - 1 && <Links left={rows.map((r) => r.iso)} right={lists[i + 1].rows.map((r) => r.iso)} active={highlighted} />}
          </section>
        ))}
      </div>
      <p className="fine">Only countries hosting at least {RATE_FLOOR.toLocaleString("en")} people are ranked. Income is GDP per person in US dollars, up to three years old where the newest is missing. Countries with no recent income figure, such as South Sudan and Syria, are left out of the third list. Serbia and Kosovo are reported together, so they are left out of the second.{hidden && " This count adds people in need of international protection and Palestine refugees under UNRWA, including those living in the State of Palestine."}</p>
    </>
  );
}

function Links({ left, right, active }: { left: string[]; right: string[]; active: string }) {
  const y = (i: number) => i * ROW + ROW / 2;
  const both = left.filter((iso) => right.includes(iso)).sort((a, b) => Number(a === active) - Number(b === active));
  return (
    <svg className="links" viewBox={`0 0 100 ${PLACES * ROW}`} preserveAspectRatio="none" aria-hidden="true">
      {both.map((iso) => <line key={iso} className={iso === active ? "active" : undefined} x1={0} x2={100} y1={y(left.indexOf(iso))} y2={y(right.indexOf(iso))} />)}
    </svg>
  );
}
