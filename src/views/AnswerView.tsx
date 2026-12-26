import { lazy, Suspense } from "react";
import type { SavedAnswer } from "../../server/answers.ts";
import { formatNumber, type Answer } from "../../shared/answer.ts";
import type { Dataset } from "../../shared/data.ts";
import { CopyLink } from "../components/CopyLink.tsx";
import type { SetState } from "../state.ts";
import { useJson } from "../useJson.ts";

const AddToReport = lazy(() => import("../components/AddToReport.tsx"));

export function AnswerView({ id, data, change }: { id: string; data: Dataset; change: SetState }) {
  const { data: saved, failed } = useJson<SavedAnswer>(`./api/answers/${encodeURIComponent(id)}`);
  if (failed) return <div className="headline" role="alert"><div><h1>This saved answer didn’t load</h1><p className="lead">Check that the link is complete, then reload the page.</p></div></div>;
  if (!saved) return <p role="status">Loading the saved answer</p>;
  const unit = saved.unit as Answer["unit"];
  const changed = saved.query.measure === "change";
  return (
    <>
      <div className="headline"><div>
        <h1>{saved.question}</h1>
        <p className="lead">Saved on {saved.savedAt.slice(0, 10)}. This page never changes.</p>
      </div></div>
      <section className="answer saved">
        <p className="answer-line">{saved.sentence}</p>
        {saved.notes.map((note) => <p key={note} className="answer-note">{note}</p>)}
        {saved.doubt && <p className="answer-note">The AI and the site’s fixed rules read this question differently. Check that the answer fits the question.</p>}
        <div className="answer-actions">
          <CopyLink to={`?view=answer&answer=${saved.id}`} />
          <button type="button" className="link" onClick={() => change({ view: "map", answer: "", question: saved.question })}>Ask this again</button>
        </div>
      </section>
      <Suspense><AddToReport answer={saved.id} /></Suspense>
      {data.version > saved.version && <p className="answer-note">This answer uses version {saved.version} of the figures. The site is now on version {data.version}, so asking again may give a different figure.</p>}
      <section className="detail">
        <h2>Where it comes from</h2>
        <p>{saved.source} Version {saved.version} of this site’s figures.</p>
        <table className="changes">
          <caption className="visually-hidden">Rows used for this answer</caption>
          <thead><tr><th scope="col">{saved.query.intent === "trend" ? "Year" : saved.query.by ? "Country" : "Group"}</th>
            {changed && <><th scope="col" className="num">{saved.query.start}</th><th scope="col" className="num">{saved.query.end}</th></>}
            <th scope="col" className="num">{changed ? "Change" : unit === "people" ? "People" : unit}</th></tr></thead>
          <tbody>{saved.rows.map((row) => (
            <tr key={row.label}><th scope="row">{row.rank ? `${row.rank}. ` : ""}{row.label}</th>
              {changed && <><td className="num">{formatNumber(row.before ?? 0)}</td><td className="num">{formatNumber(row.after ?? 0)}</td></>}
              <td className="num">{formatNumber(row.value, unit)}</td></tr>
          ))}</tbody>
        </table>
      </section>
    </>
  );
}
