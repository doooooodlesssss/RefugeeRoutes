// Everything behind sign-in: your reports, your teams, your account, one team, one report, and invitations.
import { useEffect, useState, type FormEvent } from "react";
import type { Me } from "../../server/accounts.ts";
import type { Report, ReportAnswer, SharedReport } from "../../server/reports.ts";
import type { Team } from "../../server/teams.ts";
import type { Role } from "../../server/visit.ts";
import type { Dataset } from "../../shared/data.ts";
import { AlertList } from "../components/Alerts.tsx";
import { Confirm } from "../components/Confirm.tsx";
import { CopyLink } from "../components/CopyLink.tsx";
import { RecoveryCode, SignIn } from "../components/SignIn.tsx";
import { call, passkey, rememberSignIn, useAction, useDesk, type DeskError } from "../desk.ts";
import type { SetState, State } from "../state.ts";

const ROLES: Record<Role, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
const day = (at: string) => at.slice(0, 10);
const Loading = () => <p role="status">Loading</p>;
type Go = { change: SetState };

export default function DeskPages({ state, data, change }: { state: State; data: Dataset; change: SetState }) {
  if (state.view === "shared") return <Shared key={state.id} id={state.id} data={data} />;
  if (state.view === "team") return <TeamPage key={state.id} id={state.id} change={change} />;
  if (state.view === "report") return <ReportPage key={state.id} id={state.id} data={data} change={change} />;
  if (state.view === "join") return <Join change={change} />;
  return <Desk change={change} />;
}

/** Shown when a page can't open. Signing in may be all it needs. */
function Closed({ error, reload }: { error: DeskError; reload: () => void }) {
  if (error.code === "signed_out") return <><div className="headline"><div><h1>Sign in to open this</h1></div></div><SignIn onDone={reload} /></>;
  return <div className="headline" role="alert"><div><h1>This page didn’t open</h1><p className="lead">{error.message}</p><p><a href="?view=desk">Go to your reports</a></p></div></div>;
}

function Desk({ change }: Go) {
  const { data: me, error, reload } = useDesk<Me>("me");
  useEffect(() => { if (me) rememberSignIn(me.account !== null); }, [me]);
  if (error) return <Closed error={error} reload={reload} />;
  if (!me) return <Loading />;
  if (!me.account) return (
    <>
      <div className="headline"><div><h1>Build a report from saved answers</h1><p className="lead">Keep it to yourself, work on it with a team, or share it with a link. Every figure keeps its source.</p></div></div>
      <SignIn onDone={reload} />
    </>
  );
  return <SignedIn me={me} reload={reload} change={change} />;
}

function SignedIn({ me, reload, change }: Go & { me: Me; reload: () => Promise<void> }) {
  const [title, setTitle] = useState(""), [where, setWhere] = useState(""), [team, setTeam] = useState("");
  const report = useAction(), group = useAction();
  const editable = me.teams.filter((t) => t.role !== "viewer");
  const teamName = (id: string | null) => (id ? me.teams.find((t) => t.id === id)?.name ?? "A team" : "Only you");
  const start = (e: FormEvent) => { e.preventDefault(); void report.run(async () => { const { id } = await call<{ id: string }>("POST", "reports", { title, team: where || null }); change({ view: "report", id }); }); };
  const makeTeam = (e: FormEvent) => { e.preventDefault(); void group.run(async () => { const { id } = await call<{ id: string }>("POST", "teams", { name: team }); change({ view: "team", id }); }); };
  return (
    <>
      <div className="headline"><div><h1>Your reports</h1></div></div>
      <AlertList />
      <section>
        {me.reports.length === 0 ? <p>No reports yet. Start one here, then open a saved answer and add it.</p> : (
          <table className="desk-table">
            <caption className="visually-hidden">Reports you can open</caption>
            <thead><tr><th scope="col">Title</th><th scope="col">Who can open it</th><th scope="col" className="num wide-only">Answers</th><th scope="col" className="wide-only">Changed</th></tr></thead>
            <tbody>{me.reports.map((r) => (
              <tr key={r.id}><th scope="row"><a href={`?view=report&id=${r.id}`}>{r.title}</a></th><td>{r.shared ? "Anyone with the link" : teamName(r.team)}</td><td className="num wide-only">{r.answers}</td><td className="wide-only nowrap">{day(r.updated_at)}</td></tr>
            ))}</tbody>
          </table>
        )}
        <form className="controls new" onSubmit={start}>
          <label className="grow">New report title<input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required placeholder="Syrians in Germany" /></label>
          {editable.length > 0 && <label>Who can open it<select value={where} onChange={(e) => setWhere(e.target.value)}><option value="">Only you</option>{editable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
          <button type="submit" className="btn btn-primary" disabled={report.busy}>Start a report</button>
        </form>
        {report.error && <p role="alert" className="problem">{report.error}</p>}
      </section>
      <section className="detail">
        <h2>Teams</h2>
        {me.teams.length > 0 && <ul className="plain">{me.teams.map((t) => <li key={t.id}><a href={`?view=team&id=${t.id}`}>{t.name}</a> <span>{ROLES[t.role]}</span></li>)}</ul>}
        <form className="controls new" onSubmit={makeTeam}>
          <label className="grow">New team name<input type="text" value={team} onChange={(e) => setTeam(e.target.value)} maxLength={40} required /></label>
          <button type="submit" className="btn" disabled={group.busy}>Make a team</button>
        </form>
        {group.error && <p role="alert" className="problem">{group.error}</p>}
      </section>
      <AccountSection me={me} reload={reload} />
    </>
  );
}

function AccountSection({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const [name, setName] = useState(me.account!.name), [code, setCode] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const then = (work: () => Promise<unknown>) => run(async () => { await work(); await reload(); });
  if (code) return <RecoveryCode code={code} onDone={() => setCode(null)} />;
  return (
    <section className="detail">
      <h2>Your account</h2>
      <form className="controls new" onSubmit={(e) => { e.preventDefault(); void then(() => call("PATCH", "me", { name })); }}>
        <label className="grow">Name your team sees<input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
        <button type="submit" className="btn" disabled={busy || name === me.account!.name}>Change name</button>
      </form>
      <h3>Passkeys</h3>
      <ul className="plain">{me.passkeys.map((p, i) => (
        <li key={p.id}>Passkey {i + 1}, made on {day(p.created_at)} {me.passkeys.length > 1 && <Confirm label="Remove" question="Stop this passkey from signing in?" yes="Remove passkey" busy={busy} onYes={() => void then(() => call("DELETE", `passkeys/${p.id}`))} />}</li>
      ))}</ul>
      <div className="answer-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => then(() => passkey({ purpose: "add" }))}>Add a passkey</button>
        <button type="button" className="btn" disabled={busy} onClick={() => run(async () => setCode((await call<{ recoveryCode: string }>("POST", "recovery")).recoveryCode))}>Get a new recovery code</button>
        <button type="button" className="btn" disabled={busy} onClick={() => then(() => call("POST", "signout"))}>Sign out</button>
      </div>
      <div className="answer-actions">
        <button type="button" className="link" disabled={busy} onClick={() => then(() => call("POST", "signout/everywhere"))}>Sign out on every device</button>
        <Confirm label="Delete your account" question="Your own reports and shared links go too. This can’t be undone." yes="Delete account" busy={busy} onYes={() => void then(() => call("DELETE", "me"))} />
      </div>
      {error && <p role="alert" className="problem">{error}</p>}
    </section>
  );
}

function TeamPage({ id, change }: Go & { id: string }) {
  const { data: team, error, reload } = useDesk<Team>(`teams/${id}`);
  const [link, setLink] = useState<{ token: string; role: Role } | null>(null);
  const [role, setRole] = useState<Role>("editor");
  const action = useAction();
  if (error) return <Closed error={error} reload={reload} />;
  if (!team) return <Loading />;
  const owner = team.role === "owner";
  const then = (work: () => Promise<unknown>) => void action.run(async () => { await work(); await reload(); });
  const away = (work: () => Promise<unknown>) => void action.run(async () => { await work(); change({ view: "desk", id: "" }); });
  return (
    <>
      <div className="headline"><div><h1>{team.name}</h1><p className="lead">You’re {team.role === "viewer" ? "a viewer, so you can read this team’s reports" : team.role === "editor" ? "an editor, so you can change and share this team’s reports" : "an owner, so you can manage people and delete reports"}.</p></div></div>
      <table className="desk-table">
        <caption className="visually-hidden">People in this team</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Role</th>{owner && <th scope="col"><span className="visually-hidden">Remove</span></th>}</tr></thead>
        <tbody>{team.members.map((m) => (
          <tr key={m.id}><th scope="row">{m.name}{m.id === team.you && " (you)"}</th>
            <td>{owner ? <select aria-label={`Role for ${m.name}`} value={m.role} disabled={action.busy} onChange={(e) => then(() => call("PATCH", `teams/${id}/members/${m.id}`, { role: e.target.value }))}>{Object.entries(ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : ROLES[m.role]}</td>
            {owner && <td>{m.id !== team.you && <Confirm label="Remove" question={`Remove ${m.name}?`} yes="Remove" busy={action.busy} onYes={() => then(() => call("DELETE", `teams/${id}/members/${m.id}`))} />}</td>}</tr>
        ))}</tbody>
      </table>
      {action.error && <p role="alert" className="problem">{action.error}</p>}
      {owner && (
        <section className="detail">
          <h2>Invite someone</h2>
          <p>Each link works once, for seven days. Only send it to the person it’s for.</p>
          <form className="controls new" onSubmit={(e) => { e.preventDefault(); then(async () => setLink({ ...(await call<{ token: string }>("POST", `teams/${id}/invites`, { role })), role })); }}>
            <label>They can<select value={role} onChange={(e) => setRole(e.target.value as Role)}><option value="editor">Read and change reports</option><option value="viewer">Only read reports</option></select></label>
            <button type="submit" className="btn btn-primary" disabled={action.busy}>Make a link</button>
            {link && <CopyLink key={link.token} to={`?view=join#${link.token}`} label={`Copy ${link.role} link`} />}
          </form>
          {team.invites.length > 0 && <p>{team.invites.length === 1 ? "1 link hasn’t" : `${team.invites.length} links haven’t`} been used. <button type="button" className="link" disabled={action.busy} onClick={() => { setLink(null); then(() => call("DELETE", `teams/${id}/invites`)); }}>Cancel unused links</button></p>}
        </section>
      )}
      <div className="answer-actions">
        <a href="?view=desk">Go to your reports</a>
        <Confirm label="Leave this team" question="You’ll lose access to its reports." yes="Leave team" busy={action.busy} onYes={() => away(() => call("DELETE", `teams/${id}/members/${team.you}`))} />
        {owner && <Confirm label="Delete this team" question="Its reports and shared links go too. This can’t be undone." yes="Delete team" busy={action.busy} onYes={() => away(() => call("DELETE", `teams/${id}`))} />}
      </div>
    </>
  );
}

function Join({ change }: Go) {
  // The secret part comes after the #, which browsers never send to a server.
  const [token] = useState(() => location.hash.slice(1));
  const [found, setFound] = useState<{ name: string; role: Role } | null>(null);
  const { data: me, error, reload } = useDesk<Me>("me");
  const { busy, error: problem, run } = useAction();
  if (error) return <Closed error={error} reload={reload} />;
  if (!me) return <Loading />;
  if (!found) return (
    <>
      <div className="headline"><div><h1>You’ve been invited to a team</h1></div></div>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(async () => setFound(await call("POST", "invites/look", { token })))}>See the invitation</button>
      {problem && <p role="alert" className="problem">{problem}</p>}
    </>
  );
  return (
    <>
      <div className="headline"><div><h1>Join {found.name}</h1><p className="lead">You’ll be able to {found.role === "viewer" ? "read" : "read, change and share"} this team’s reports. People in it will see your name.</p></div></div>
      {me.account
        ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(async () => { const { team } = await call<{ team: string }>("POST", "invites/accept", { token }); change({ view: "team", id: team }); })}>Join as {me.account.name}</button>
        : <SignIn onDone={reload} />}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </>
  );
}

function ReportPage({ id, data, change }: Go & { id: string; data: Dataset }) {
  const { data: report, error, reload } = useDesk<Report>(`reports/${id}`);
  const [title, setTitle] = useState<string | null>(null);
  const { busy, error: problem, run } = useAction();
  if (error) return <Closed error={error} reload={reload} />;
  if (!report) return <Loading />;
  const ids = report.answers.map((a) => a.id);
  const save = (next: { title?: string; answers?: string[] }) => run(async () => { await call("PUT", `reports/${id}`, { title: report.title, answers: ids, stamp: report.stamp, ...next }); await reload(); });
  const move = (from: number, to: number) => { const next = [...ids]; next.splice(to, 0, ...next.splice(from, 1)); void save({ answers: next }); };
  const share = (on: boolean) => void run(async () => { await call("POST", `reports/${id}/share`, { on }); await reload(); });
  return (
    <>
      <div className="headline"><div>
        {title === null ? <h1>{report.title}</h1> : (
          <form className="controls new" onSubmit={async (e) => { e.preventDefault(); if (await save({ title })) setTitle(null); }}>
            <label className="grow">Title<input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required autoFocus /></label>
            <button type="submit" className="btn btn-primary" disabled={busy}>Save title</button>
            <button type="button" className="link" onClick={() => setTitle(null)}>Cancel</button>
          </form>
        )}
        <p className="lead">{report.team ? <>Belongs to <a href={`?view=team&id=${report.team.id}`}>{report.team.name}</a>.</> : "Only you can change this."} {report.share ? "Anyone with the link can read it." : report.team ? "Only the team can read it." : "Only you can read it."} Changed on <span className="nowrap">{day(report.updated_at)}</span>.</p>
      </div></div>
      <div className="answer-actions bar-actions">
        {report.canEdit && title === null && <button type="button" className="btn" onClick={() => setTitle(report.title)}>Change title</button>}
        {report.canEdit && !report.share && <button type="button" className="btn" disabled={busy} onClick={() => share(true)}>Share with a link</button>}
        {report.share && <CopyLink to={`?view=shared&id=${report.share}`} label="Copy shared link" />}
        {report.canEdit && report.share && <button type="button" className="link" disabled={busy} onClick={() => share(false)}>Stop sharing</button>}
        {report.canDelete && <Confirm label="Delete this report" question="This can’t be undone." yes="Delete report" busy={busy} onYes={() => void run(async () => { await call("DELETE", `reports/${id}`); change({ view: "desk", id: "" }); })} />}
      </div>
      {problem && <p role="alert" className="problem">{problem}</p>}
      {report.answers.length === 0 && <p className="empty">Nothing here yet. {report.canEdit && <><a href="./">Ask a question</a>, save the answer, then add it from its page.</>}</p>}
      <ol className="report">{report.answers.map((a, i) => (
        <li key={a.id}><Entry answer={a} data={data} />
          {report.canEdit && <div className="answer-actions">
            {a.revised && <button type="button" className="btn" disabled={busy} aria-label={`Use the new figure: ${a.question}`} onClick={() => run(async () => { await call("POST", `reports/${id}/refresh`, { answer: a.id, stamp: report.stamp }); await reload(); })}>Use the new figure</button>}
            {i > 0 && <button type="button" className="link" disabled={busy} aria-label={`Move up: ${a.question}`} onClick={() => move(i, i - 1)}>Move up</button>}
            {i < ids.length - 1 && <button type="button" className="link" disabled={busy} aria-label={`Move down: ${a.question}`} onClick={() => move(i, i + 1)}>Move down</button>}
            <button type="button" className="link" disabled={busy} aria-label={`Take out: ${a.question}`} onClick={() => save({ answers: ids.filter((x) => x !== a.id) })}>Take out</button>
          </div>}
        </li>
      ))}</ol>
    </>
  );
}

function Shared({ id, data }: { id: string; data: Dataset }) {
  const { data: report, error, reload } = useDesk<SharedReport>(`shared/${id}`);
  if (error) return <Closed error={error} reload={reload} />;
  if (!report) return <Loading />;
  return (
    <>
      <div className="headline"><div><h1>{report.title}</h1><p className="lead">Made with RefugeeRoutes. Changed on <span className="nowrap">{day(report.updated_at)}</span>.</p></div></div>
      {report.answers.length === 0 && <p className="empty">This report has no answers in it yet.</p>}
      <ol className="report">{report.answers.map((a) => <li key={a.id}><Entry answer={a} data={data} /></li>)}</ol>
    </>
  );
}

function Entry({ answer, data }: { answer: ReportAnswer; data: Dataset }) {
  return (
    <>
      <h2>{answer.question}</h2>
      <p className="answer-line">{answer.sentence}</p>
      {answer.notes.map((note) => <p key={note} className="answer-note">{note}</p>)}
      {answer.revised && <div className="revised"><p><strong>The figure has changed since this was saved.</strong> In version {answer.revised.version}: {answer.revised.sentence}</p></div>}
      {answer.doubt && <p className="answer-note">The AI and the site’s fixed rules read this question differently. Check that the answer fits the question.</p>}
      {answer.unchecked && <p className="answer-note">This figure couldn’t be compared with version {answer.unchecked}, so check it before you use it.</p>}
      <p className="source">{answer.source} Version {answer.version}{data.version > answer.version && ` (the site is now on version ${data.version})`}. <a href={`?view=answer&answer=${answer.id}`}>See the rows behind this</a></p>
    </>
  );
}
