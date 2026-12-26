import { useJson } from "../useJson.ts";

type Item = { id: string; kind: string; question: string; right: boolean; exact?: boolean; got: string; want: string };
type Run = { set: "dev" | "held-out"; system: "query" | "prompt" | "rules"; model: string | null; date: string; right: number; total: number; exact?: number; answers: Item[] };
type Scores = { questions: { dev: number; heldOut: number }; runs: Run[] };

const SYSTEMS: { key: Run["system"]; name: string; how: string }[] = [
  { key: "query", name: "AI writes a query", how: "The model turns the question into a query. Code checks it, runs it and fills in the figures." },
  { key: "prompt", name: "Old chatbot’s method", how: "Yearly totals and the top five origins are pasted into the prompt, and the model answers from them." },
  { key: "rules", name: "Fixed rules, no AI", how: "Patterns written by hand. The site uses these when the AI isn’t available." },
];
const KINDS = ["lookup", "ranking", "comparison", "trend", "ambiguous", "trick"];

export function ScorecardView() {
  const { data, failed } = useJson<Scores>("./data/scorecard.json");
  if (failed) return <p role="alert">The scorecard didn’t load. Reload the page to try again.</p>;
  if (!data) return <p role="status">Loading the scorecard</p>;
  const run = (system: Run["system"], set: Run["set"]) => data.runs.find((r) => r.system === system && r.set === set);
  const score = (r?: Run) => (r ? `${r.right} of ${r.total}` : "Not run yet");
  const final = run("query", "held-out"), practice = run("query", "dev");
  const detailed = data.runs.filter((r) => r.set === "held-out" || !run(r.system, "held-out"));

  return (
    <>
      <div className="headline"><div>
        <h1>{final ? `The AI got ${final.right} of ${final.total} unseen questions right` : practice ? `The AI got ${practice.right} of ${practice.total} practice questions right` : "The AI hasn’t been scored yet"}</h1>
        <p className="lead">{final ? "These questions were never used to tune it. Every miss is listed below." : practice ? "It was tuned on these questions, so expect it to do worse on new ones. The fair test, on questions it has never seen, hasn’t been run yet." : "The test is built, and the fixed rules have been through it. The AI’s score goes here once it has been run."}</p>
      </div></div>
      <section className="sheet pad">
        <table className="scores">
          <caption className="visually-hidden">Right answers by method</caption>
          <thead><tr><th scope="col">Method</th><th scope="col" className="num">Unseen questions</th><th scope="col" className="num">Tuning questions</th></tr></thead>
          <tbody>{SYSTEMS.map(({ key, name, how }) => (
            <tr key={key}><th scope="row">{name}<span>{how}</span>{(run(key, "held-out") ?? run(key, "dev"))?.model && <span>Model: {(run(key, "held-out") ?? run(key, "dev"))!.model}</span>}</th>
              <td className="num">{score(run(key, "held-out"))}</td><td className="num">{score(run(key, "dev"))}</td></tr>
          ))}</tbody>
        </table>
      </section>
      <section className="prose">
        <h2>How to read this</h2>
        <p>Only the unseen column is a fair score. The {data.questions.dev} tuning questions were used to improve the rules and the prompt, so those scores flatter them.</p>
        {final && <p>Another AI model wrote the unseen questions from a description of the data, without seeing this site’s code or the tuning questions. The right answers were set before the test, which was run once.</p>}
        {final && <p>These scores are from before a round of fixes on 26 December 2026, some of them for misses listed below. A fair score for the site as it is now needs new questions.</p>}
        <p>A list or comparison is right if the top country is right. Any other answer has to be within 1% of the true figure. For an ambiguous name, the right move is to ask. For a trick question, it’s to say no.</p>
      </section>
      {detailed.map((r) => <Detail key={r.system + r.set} run={r} />)}
    </>
  );
}

function Detail({ run }: { run: Run }) {
  const misses = run.answers.filter((a) => !a.right);
  return (
    <section className="detail">
      <h2>{SYSTEMS.find((s) => s.key === run.system)!.name}, {run.set === "dev" ? "tuning" : "unseen"} questions</h2>
      <p>Run on {run.date}.{run.exact !== undefined && ` The query matched in every part for ${run.exact} of ${run.total}.`}</p>
      <div className="split">
        <table>
          <thead><tr><th scope="col">Kind of question</th><th scope="col" className="num">Right</th></tr></thead>
          <tbody>{KINDS.map((kind) => { const all = run.answers.filter((a) => a.kind === kind); return all.length > 0 && <tr key={kind}><th scope="row">{kind[0].toUpperCase() + kind.slice(1)}</th><td className="num">{all.filter((a) => a.right).length} of {all.length}</td></tr>; })}</tbody>
        </table>
        <div>
          <h3>{misses.length ? `What it got wrong` : "Nothing wrong in this set"}</h3>
          <ul className="misses">{misses.map((a) => <li key={a.id}><p>{a.question}</p><p>It gave: {a.got}. Right answer: {a.want}.</p></li>)}</ul>
        </div>
      </div>
    </section>
  );
}
