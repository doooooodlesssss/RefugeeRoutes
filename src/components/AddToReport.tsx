import { useState } from "react";
import type { Me } from "../../server/accounts.ts";
import type { Report } from "../../server/reports.ts";
import { call, useAction, useDesk } from "../desk.ts";

export default function AddToReport({ answer }: { answer: string }) {
  const { data: me } = useDesk<Me>("me");
  const [chosen, setChosen] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  if (!me) return null;
  if (!me.account) return <p className="add"><a href="?view=desk">Sign in to put this in a report</a></p>;
  const reports = me.reports.filter((r) => r.canEdit);
  if (!reports.length) return <p className="add"><a href="?view=desk">Start a report to put this in</a></p>;
  const id = chosen || reports[0].id;
  const add = () => run(async () => {
    const { title, stamp, answers } = await call<Report>("GET", `reports/${id}`);
    const ids = answers.map((a) => a.id);
    if (!ids.includes(answer)) await call("PUT", `reports/${id}`, { title, stamp, answers: [...ids, answer] });
    setAdded(id);
  });
  return (
    <div className="controls add">
      <label>Put this in a report
        <select value={id} onChange={(e) => { setChosen(e.target.value); setAdded(null); }}>
          {reports.map((r) => <option key={r.id} value={r.id}>{r.title}{r.team ? ` (${me.teams.find((t) => t.id === r.team)?.name})` : ""}</option>)}
        </select>
      </label>
      {added === id ? <a className="btn" href={`?view=report&id=${id}`}>Added. Open the report</a> : <button type="button" className="btn" disabled={busy} onClick={add}>Add</button>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
