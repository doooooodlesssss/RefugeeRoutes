import { useCallback, useEffect, useState } from "react";
import type { Alert } from "../../server/alerts.ts";
import { call, useAction, useDesk } from "../desk.ts";

/** One line at the top of every page, for someone signed in who hasn't seen a change yet. */
export default function AlertBar({ view }: { view: string }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const look = useCallback(() => { call<{ alerts: Alert[] }>("GET", "alerts").then((r) => setAlerts(r.alerts), () => setAlerts([])); }, []);
  // Looks again on every page, so it goes away once the changes have been read.
  useEffect(look, [look, view]);
  if (!alerts.length || view === "desk" || view === "report") return null;
  return (
    <div className="alert-bar" role="status"><div className="container">
      {alerts.length === 1 ? "The figure in your report changed." : `Figures changed in ${alerts.length} of your reports.`} <a href="?view=desk">See what changed</a>
    </div></div>
  );
}

/** The full list, on the reports page. */
export function AlertList() {
  const { data, reload } = useDesk<{ alerts: Alert[] }>("alerts");
  const { busy, error, run } = useAction();
  if (!data?.alerts.length) return null;
  return (
    <section className="answer alerts">
      <h2>{data.alerts.length === 1 ? "The figure in your report changed" : "Figures in your reports changed"}</h2>
      <ul>{data.alerts.map((a) => (
        <li key={`${a.report} ${a.version}`}>
          <h3><a href={`?view=report&id=${a.report}`}>{a.title}</a></h3>
          {a.changes.map((c) => <dl key={c.question}><dt>Before</dt><dd>{c.before}</dd><dt>Now</dt><dd>{c.after}</dd></dl>)}
          <button type="button" className="link" disabled={busy} aria-label={`Mark as read: ${a.title}`} onClick={() => run(async () => { await call("POST", `alerts/${a.report}/read`, { version: a.version, told: a.told }); await reload(); })}>Mark as read</button>
        </li>
      ))}</ul>
      {error && <p role="alert" className="problem">{error}</p>}
    </section>
  );
}
