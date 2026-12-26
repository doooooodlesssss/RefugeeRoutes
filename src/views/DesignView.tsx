import { LIMITS } from "../../server/limits.ts";
import { whole } from "../format.ts";
import { useJson } from "../useJson.ts";

type Load = { measured: string; seconds: number; results: { name: string; what: string; perSecond: number; requests: number; failed: number; middle: number; slow: number; slowest: number }[] };

export function DesignView() {
  const load = useJson<Load>("./data/load.json").data;
  const failed = load?.results.reduce((n, r) => n + r.failed, 0) ?? 0, sent = load?.results.reduce((n, r) => n + r.requests, 0) ?? 0;
  return (
    <>
      <div className="headline"><div>
        <h1>How this is built, and why</h1>
        <p className="lead">A wrong number about refugees does harm, so most of these choices trade features for figures you can check.</p>
      </div></div>
      <div className="prose">
        <h2>The AI never writes a number</h2>
        <p>It turns a question into a small query. Code checks the query against the words you typed, runs it, and writes the sentence. The AI can still misread a question, but it can’t invent a figure. The <a href="?view=scorecard">scorecard</a> shows how often it gets one wrong. When the AI isn’t available, fixed rules read the question.</p>
        <h2>A saved figure can’t be faked or changed</h2>
        <p>Your browser sends the question and the query, never the figure. The server works the figure out again from its own database and saves it with its source and data version. It also checks that the query really is this site’s reading of that question. When UNHCR revises a number, the saved answer stays as it was, and a new one is made beside it.</p>
        <h2>One change, one alert</h2>
        <p>Every minute a job looks for reports that haven’t been checked against the newest figures. All its progress is in the database, so if it stops halfway the next run carries on. An alert is stored under its person, report and version, so a second copy can’t exist. Adding an outdated answer later makes the alert unread again. The tests stop the job before and after every database call, and everyone still gets exactly one alert.</p>
        <h2>Nothing here can point to a refugee</h2>
        <p>The figures are UNHCR’s published totals for whole countries. Reports have no space for notes, and saved questions can only use words the site knows. It holds no camps, no routes and no refugee’s name, so it can’t leak them.</p>
      </div>
      {load && <section className="detail">
        <h2>How much traffic it can take</h2>
        <p>On {load.measured} I sent {whole(sent)} requests to the live site from one computer, at a steady rate for {load.seconds} seconds each. {failed === 0 ? "None failed." : `${whole(failed)} failed.`} Times are in milliseconds and include the trip over the internet.</p>
        <table>
          <thead><tr><th scope="col">Request</th><th scope="col" className="num">Each second</th><th scope="col" className="num">Typical</th><th scope="col" className="num">95% within</th><th scope="col" className="num">99% within</th></tr></thead>
          <tbody>{load.results.map((r) => <tr key={`${r.name} ${r.perSecond}`}><th scope="row">{r.name}</th><td className="num">{r.perSecond}</td><td className="num">{r.middle}</td><td className="num">{r.slow}</td><td className="num">{r.slowest}</td></tr>)}</tbody>
        </table>
        <p>This was measured before the limits below were added. It shows short bursts, not a whole day, and I didn’t go past 100 a second, so I don’t know where it breaks.</p>
      </section>}
      <section className="detail">
        <h2>Limits for each visitor</h2>
        <p>The site runs on free plans, so one person could use up everyone’s share. From one connection you can ask the AI {LIMITS.ask[0]} new questions an hour, save {LIMITS.save[0]} answers an hour, and make {LIMITS.signup[0]} accounts a day. Past the first limit, the fixed rules read your questions instead.</p>
        <p>Counting needs a way to tell visitors apart. The site scrambles your IP address with a random key, counts the scrambled form, and deletes the key when the day ends. The address itself is never saved.</p>
      </section>
      <section className="detail">
        <h2>What happens when something breaks</h2>
        <table>
          <thead><tr><th scope="col">If this happens</th><th scope="col">The site does this</th></tr></thead>
          <tbody>
            <tr><th scope="row">The AI’s free allowance runs out</th><td>Fixed rules read the question, and the answer says so</td></tr>
            <tr><th scope="row">The database is down</th><td>The map and answers still work. Saving and reports don’t</td></tr>
            <tr><th scope="row">New UNHCR figures fail a check</th><td>Nothing is published, and the old figures stay</td></tr>
            <tr><th scope="row">One saved answer can’t be checked</th><td>The others go ahead, and the report says which figure to check</td></tr>
            <tr><th scope="row">The site’s own code breaks</th><td>The kind of error and its place in the code are recorded, without anything you typed. A check every hour tells me</td></tr>
          </tbody>
        </table>
      </section>
      <div className="prose">
        <h2>Where it falls short</h2>
        <ul>
          <li>The free plan allows 100,000 server requests a day, a little over one a second on average. The limits above don’t stop someone from using those up. That needs a paid plan or a rule on my own domain.</li>
          <li>The free plan also allows 10 milliseconds of computing for each request. In a sample of 55 on the live site, 8 went over, and the slowest took 30. All of them were answered, but Cloudflare could cut requests like that off.</li>
          <li>Alerts only show on the site. Sending email would mean storing addresses.</li>
          <li>New figures wait for me to look them over and publish them, so an alert can be days behind UNHCR.</li>
        </ul>
        <p>The code, tests and load test are <a href="https://github.com/doooooodlesssss/RefugeeRoutes">on GitHub</a>.</p>
      </div>
    </>
  );
}
