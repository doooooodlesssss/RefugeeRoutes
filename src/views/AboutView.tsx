import type { Dataset } from "../../shared/data.ts";
import { whole } from "../format.ts";
import { useJson } from "../useJson.ts";

type Forecast = { year: number; sameAsLastYear: number; trendLine: number; sudden: number; suddenSeen: number };
type Bench = { date: string; machine: string; rows: number; repeats: number; queries: { name: string; plain: number; indexed: number; browser: number }[] };

export function AboutView({ data }: { data: Dataset }) {
  const forecast = useJson<Forecast[]>("./data/forecast.json").data;
  const bench = useJson<Bench>("./data/bench.json").data;
  const refugees = data.total("refugees", data.to, { origins: ["VEN"], hosts: ["COL"] });
  const others = data.total("oip", data.to, { origins: ["VEN"], hosts: ["COL"] });
  const sudden = forecast?.reduce((n, f) => n + f.sudden, 0) ?? 0;
  const seen = forecast?.reduce((n, f) => n + f.suddenSeen, 0) ?? 0;
  const ms = (n: number) => (n < 0.1 ? "under 0.1" : n.toLocaleString("en", { maximumFractionDigits: 1 }));

  return (
    <>
      <div className="headline"><div>
        <h1>What these numbers can and can’t tell you</h1>
        <p className="lead">The figures come from UNHCR, for the end of each year from {data.from} to {data.to}.</p>
      </div></div>
      <div className="prose">
        <h2>Why Colombia looks empty</h2>
        <p>UNHCR lists {whole(refugees)} refugees from Venezuela in Colombia, and {whole(others)} Venezuelans there as “other people in need of international protection”. Both are correct. A map that only draws refugees misses almost all of them.</p>
        <p>Palestine refugees under UNRWA, a separate UN agency, are missing from the usual count too. “Show who’s missing” adds both groups in their own colours. Asylum seekers and people displaced inside their own country are separate again, and you can pick them under “Group”.</p>
        <h2>How to read the map</h2>
        <ul>
          <li>It shows where people are from and where they live now. It doesn’t show how they travelled, so there are no route lines.</li>
          <li>A rise from one year to the next isn’t the number who arrived. People also return, are born, die or become citizens, and old counts get corrected.</li>
          <li>Stateless people and displaced people overlap, so those groups are never added together.</li>
          <li>It stops at country level. There are no camps, border crossings or live locations.</li>
        </ul>
        <h2>How a question gets answered</h2>
        <p>An AI model turns your question into a small query, and that’s all it does. Code then checks the query: the countries and years must match the ones you typed, and an unclear name like “Congo” gets a question back. Only then does it run on the data. The model never sees or writes a figure. <a href="?view=design">How it’s built</a> explains the other choices.</p>
        <p>When the AI isn’t available, fixed rules read the question instead. The answer always says which one was used.</p>
      </div>
      {forecast && <section className="detail">
        <h2>Why there’s no forecast</h2>
        <p>I tested two simple ones. Between {forecast[0].year} and {forecast.at(-1)!.year}, {sudden} country pairs went from under 1,000 refugees to over 5,000 in a single year. The trend line saw {seen === 0 ? "none" : seen} of them coming.</p>
        <table>
          <caption>How far off each method was, as a share of the people counted</caption>
          <thead><tr><th scope="col">Year</th><th scope="col" className="num">Same as last year</th><th scope="col" className="num">Trend line</th><th scope="col" className="num">Sudden rises</th></tr></thead>
          <tbody>{forecast.map((f) => <tr key={f.year}><th scope="row">{f.year}</th><td className="num">{f.sameAsLastYear.toFixed(1)}%</td><td className="num">{f.trendLine.toFixed(1)}%</td><td className="num">{f.sudden}</td></tr>)}</tbody>
        </table>
      </section>}
      <section className="detail">
        <h2>What an account stores</h2>
        <p>The name you type, the public half of your passkey, and your teams and reports. There’s no email, password or phone number, and the site doesn’t save IP addresses. To limit how much one visitor can use, it counts a scrambled form that can’t be traced once the day ends. The secret half of a passkey never leaves your devices.</p>
        <p>A report holds a title and saved answers. It has no space for notes, because a leaked note about one refugee could put them in danger. Deleting your account deletes your own reports and their links. Reports you made for a team stay with the team.</p>
      </section>
      {bench && <section className="detail">
        <h2>Why the map doesn’t need a database</h2>
        <p>Your browser holds all the figures, so the map and answers don’t wait for a server. Only saved answers, reports and accounts use a database. These are the same queries, run {whole(bench.repeats)} times each on {whole(bench.rows)} rows. The table shows the typical time in milliseconds, measured on {bench.machine}. The database figures don’t include the internet trip a real visitor would add.</p>
        <table>
          <thead><tr><th scope="col">Query</th><th scope="col" className="num">MongoDB</th><th scope="col" className="num">MongoDB, indexed</th><th scope="col" className="num">This site’s code</th></tr></thead>
          <tbody>{bench.queries.map((q) => <tr key={q.name}><th scope="row">{q.name}</th><td className="num">{ms(q.plain)}</td><td className="num">{ms(q.indexed)}</td><td className="num">{ms(q.browser)}</td></tr>)}</tbody>
        </table>
      </section>}
    </>
  );
}
