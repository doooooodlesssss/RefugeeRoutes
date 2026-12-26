import { useMemo, useState } from "react";
import { GROUP, inSentence } from "../../shared/answer.ts";
import type { Dataset, Measure } from "../../shared/data.ts";
import { whole } from "../format.ts";
import { useJson } from "../useJson.ts";

type Summary = { revised: number; added: number; removed: number; context: number; newYears: number[]; newFigures: number };
type Version = { id: number; downloaded: string; from: number; to: number; figures: number; summary: Summary | null };
type Change = { year: number; group: Measure | "residents" | "income"; origin: string | null; host: string; before: number; after: number };

const FIRST = 50;
const count = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;
const groupName = (g: Change["group"]) => (g === "residents" ? "Population" : g === "income" ? "Income per person, US dollars" : GROUP[g].label);
const where = (c: Change, data: Dataset) => (!c.origin ? data.name(c.host) : c.origin === c.host ? `In ${inSentence(data.name(c.host))}` : `From ${inSentence(data.name(c.origin))}, in ${inSentence(data.name(c.host))}`);
const people = (s: Summary) => s.revised + s.added + s.removed;
const what = (s: Summary | null) => {
  if (!s) return "The first version saved";
  const parts = [
    people(s) > 0 && `${count(people(s), "UNHCR figure")} changed`,
    s.context > 0 && `${count(s.context, "population or income figure")} changed`,
    s.newFigures > 0 && `${s.newYears.join(", ")} added, with ${count(s.newFigures, "figure")}`,
  ].filter(Boolean);
  return parts.join(". ");
};

export function ChangesView({ data }: { data: Dataset }) {
  const { data: versions, failed } = useJson<Version[]>("./data/versions/index.json");
  const [picked, setPicked] = useState<number | null>(null);
  if (failed) return <p role="alert">The list of versions didn’t load. Reload the page to try again.</p>;
  if (!versions) return <p role="status">Loading the versions</p>;
  const newest = versions.at(-1)!;
  const changed = versions.filter((v) => v.summary);
  const shown = changed.find((v) => v.id === picked) ?? changed.at(-1);

  return (
    <>
      <div className="headline"><div>
        <h1>{newest.summary ? (people(newest.summary) > 0 ? `${count(people(newest.summary), "UNHCR figure")} changed in the last update` : "The last update changed no earlier UNHCR figures") : "No figure has changed yet"}</h1>
        <p className="lead">UNHCR goes back and corrects old years. When a figure here changes, this site saves a new version and lists every difference. Records start with version 1, downloaded on {versions[0].downloaded}.</p>
      </div></div>
      <section className="sheet pad">
          <table className="changes">
            <caption className="visually-hidden">Every version of the figures, newest first</caption>
            <thead><tr><th scope="col">Version</th><th scope="col">What changed</th><th scope="col">File</th></tr></thead>
            <tbody>{[...versions].reverse().map((v) => (
              <tr key={v.id}><th scope="row">{v.id}<span className="nowrap">{v.downloaded}</span></th><td>{what(v.summary)}</td>
                <td><a href={`./data/versions/${v.id}.json.gz`} download={`refugeeroutes-version-${v.id}.json.gz`} aria-label={`Download version ${v.id}`}>Download</a></td></tr>
            ))}</tbody>
          </table>
      </section>
      {shown && <section className="detail">
        <h2>What changed in version {shown.id}</h2>
        {changed.length > 1 && <div className="controls"><label>Version<select value={shown.id} onChange={(e) => setPicked(Number(e.target.value))}>{[...changed].reverse().map((v) => <option key={v.id} value={v.id}>Version {v.id}, {v.downloaded}</option>)}</select></label></div>}
        <Changes key={shown.id} id={shown.id} data={data} />
      </section>}
      <section className="prose">
        <h2>What counts as a change</h2>
        <p>Every figure an answer can use is compared: each group, for each pair of countries, in each year, plus the World Bank’s population and income figures. Figures for a year that wasn’t there before are counted apart, because nothing was corrected.</p>
        <p>The site reads a blank and a zero the same way, so a blank that becomes a zero isn’t listed.</p>
      </section>
    </>
  );
}

function Changes({ id, data }: { id: number; data: Dataset }) {
  const { data: changes, failed } = useJson<Change[]>(`./data/versions/${id}.changes.json`);
  const [country, setCountry] = useState("");
  const [all, setAll] = useState(false);
  const countries = useMemo(() => [...new Set((changes ?? []).flatMap((c) => (c.origin ? [c.origin, c.host] : [c.host])))].map((iso) => ({ iso, name: data.name(iso) })).sort((a, b) => a.name.localeCompare(b.name)), [changes, data]);
  if (failed) return <p role="alert">The changes didn’t load. Reload the page to try again.</p>;
  if (!changes) return <p role="status">Loading the changes</p>;
  if (!changes.length) return <p>No earlier figure changed.</p>;
  const found = changes.filter((c) => !country || c.origin === country || c.host === country);
  const rows = all ? found : found.slice(0, FIRST);
  return (
    <>
      <div className="controls"><label>Country<select value={country} onChange={(e) => { setCountry(e.target.value); setAll(false); }}><option value="">Every country</option>{countries.map((c) => <option key={c.iso} value={c.iso}>{c.name}</option>)}</select></label></div>
      <p>{rows.length < found.length ? `The first ${rows.length} of ${whole(found.length)} changes` : count(found.length, "change")}. People first, then population and income, with the biggest changes at the top.</p>
      <table className="changes">
        <caption className="visually-hidden">Changes in version {id}</caption>
        <thead><tr><th scope="col">Figure</th><th scope="col" className="num">Was</th><th scope="col" className="num">Now</th><th scope="col" className="num wide-only">Difference</th></tr></thead>
        <tbody>{rows.map((c) => (
          <tr key={`${c.group}|${c.origin}|${c.host}|${c.year}`}>
            <th scope="row">{groupName(c.group)}<span>{where(c, data)}, {c.year}</span></th>
            <td className="num">{c.before ? whole(c.before) : "None"}</td><td className="num">{c.after ? whole(c.after) : "None"}</td>
            <td className="num wide-only">{c.after > c.before ? "+" : "−"}{whole(Math.abs(c.after - c.before))}</td>
          </tr>
        ))}</tbody>
      </table>
      {rows.length < found.length && <button type="button" className="btn" onClick={() => setAll(true)}>Show all {whole(found.length)}</button>}
    </>
  );
}
