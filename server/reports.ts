// Reports: a title and saved answers, in order. A report belongs to one person or one team.
import { runQuery } from "../shared/answer.ts";
import { MAX_ATTEMPTS, printed, whatChanged } from "./alerts.ts";
import { ANSWER_COLUMNS, storeAnswer, toAnswer, type SavedAnswer, type StoredAnswer } from "./answers.ts";
import { findVersion, readVersion, runOn, type Database } from "./stored.ts";
import { Refusal, secret, signedIn, type Role, type Visit } from "./visit.ts";

const MAX_REPORTS = 200, MAX_ANSWERS = 50, MAX_TITLE = 100;
export type ReportSummary = { id: string; title: string; team: string | null; shared: boolean; canEdit: boolean; answers: number; updated_at: string };
/** revised is what the figure says now, if UNHCR has changed it. unchecked is a version it couldn't be compared with. */
export type ReportAnswer = SavedAnswer & { revised: { version: number; sentence: string } | null; unchecked: number | null };
export type SharedReport = { title: string; updated_at: string; answers: ReportAnswer[] };
export type Report = SharedReport & { id: string; team: { id: string; name: string } | null; share: string | null; stamp: string; canEdit: boolean; canDelete: boolean };

/** Goes into every write, so access lost a moment ago is already lost. Takes the account twice. */
const CAN_EDIT = "(reports.owner = ? OR EXISTS (SELECT 1 FROM members WHERE members.team = reports.team AND members.account = ? AND members.role IN ('owner', 'editor')))";

export async function reportsFor(db: Database, account: string): Promise<ReportSummary[]> {
  const { results } = await db.prepare(`SELECT reports.id, reports.title, reports.team, reports.share IS NOT NULL AS shared, ${CAN_EDIT} AS canEdit, reports.updated_at,
      (SELECT count(*) FROM report_answers WHERE report = reports.id) AS answers
    FROM reports WHERE reports.owner = ? OR reports.team IN (SELECT team FROM members WHERE account = ?) ORDER BY reports.updated_at DESC LIMIT 500`)
    .bind(account, account, account, account).all<Omit<ReportSummary, "shared" | "canEdit"> & { shared: number; canEdit: number }>();
  return results.map((r) => ({ ...r, shared: Boolean(r.shared), canEdit: Boolean(r.canEdit) }));
}

type Row = { id: string; title: string; share: string | null; stamp: string; updated_at: string; team: string | null; team_name: string | null; role: Role };
/** People without access are told the report doesn't exist. */
async function access(visit: Visit, id: string, needs?: "edit" | "delete"): Promise<Row & { account: string }> {
  const account = await signedIn(visit);
  const row = await visit.db.prepare(`SELECT reports.id, reports.title, reports.share, reports.stamp, reports.updated_at, reports.team, teams.name AS team_name, coalesce(members.role, 'owner') AS role
    FROM reports LEFT JOIN teams ON teams.id = reports.team LEFT JOIN members ON members.team = reports.team AND members.account = ?
    WHERE reports.id = ? AND (reports.owner = ? OR members.role IS NOT NULL)`).bind(account.id, id, account.id).first<Row>();
  if (!row) throw new Refusal(404, "not_found", "There is no report here that you can open.");
  if (needs === "edit" && row.role === "viewer") throw new Refusal(403, "not_allowed", "You can read this report but not change it. Ask a team owner to make you an editor.");
  if (needs === "delete" && row.role !== "owner") throw new Refusal(403, "not_allowed", "Only a team’s owners can delete its reports.");
  return { ...row, account: account.id };
}

async function answersIn(db: Database, report: string): Promise<ReportAnswer[]> {
  const { results } = await db.prepare(`SELECT ${ANSWER_COLUMNS},
      (SELECT json_object('version', version, 'after', after) FROM revisions WHERE report = report_answers.report AND answer = answers.id ORDER BY version DESC LIMIT 1) AS revised,
      (SELECT max(version) FROM checks WHERE answer = answers.id AND changed IS NULL AND attempts >= ${MAX_ATTEMPTS} AND version = (SELECT max(id) FROM versions)) AS unchecked
    FROM report_answers JOIN answers ON answers.id = report_answers.answer JOIN versions ON versions.id = answers.version WHERE report_answers.report = ? ORDER BY report_answers.position`).bind(report).all<StoredAnswer & { revised: string | null; unchecked: number | null }>();
  return results.map(({ revised, unchecked, ...row }) => {
    const answer = toAnswer(row), now = revised ? JSON.parse(revised) as { version: number; after: string } : null, mine = printed(answer);
    // A figure can be changed and later changed back.
    return { ...answer, revised: now && now.after !== mine ? { version: now.version, sentence: whatChanged(mine, now.after).after } : null, unchecked };
  });
}

export async function read(visit: Visit, id: string): Promise<Report> {
  const row = await access(visit, id);
  return {
    id: row.id, title: row.title, share: row.share, stamp: row.stamp, updated_at: row.updated_at, team: row.team ? { id: row.team, name: row.team_name! } : null,
    canEdit: row.role !== "viewer", canDelete: row.role === "owner", answers: await answersIn(visit.db, id),
  };
}

/** What anyone with the link sees. It says nothing about who made the report. */
export async function readShared({ db }: Visit, share: string): Promise<SharedReport> {
  const row = await db.prepare("SELECT id, title, updated_at FROM reports WHERE share = ?").bind(share).first<Pick<Row, "id" | "title" | "updated_at">>();
  if (!row) throw new Refusal(404, "not_found", "There is no shared report at this link. Its owner may have stopped sharing it.");
  return { title: row.title, updated_at: row.updated_at, answers: await answersIn(db, row.id) };
}

const TITLE_WORDS = new Set("report reports briefing brief update updates summary overview factsheet fact facts sheet key draft story story's notes statistics stats analysis background annual monthly weekly quarterly special final part spotlight focus regional region refugees' vs per capita".split(" "));
/** A title can only use words the site knows, like a saved question, so nobody can be named in one. */
async function readTitle({ db, body }: Visit): Promise<string> {
  const title = typeof body.title === "string" ? body.title.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (!title || title.length > MAX_TITLE) throw new Refusal(422, "bad_title", `A title needs between 1 and ${MAX_TITLE} characters.`);
  const latest = await db.prepare("SELECT max(id) AS id FROM versions").first<{ id: number }>();
  const { names } = (await findVersion(db, latest!.id))!;
  const [stranger] = [...names.unknown(title, true).filter((w) => !w.toLowerCase().split("-").every((part) => TITLE_WORDS.has(part))), ...(title.match(/\d{5,}|[^\p{L}\p{M}\p{N}\s.,:;'’"“”()?!&%–—-]/gu) ?? [])];
  if (stranger) throw new Refusal(422, "unknown_word", `Titles can only use words this site knows, so nobody can be named in one. Try it without “${stranger}”.`);
  return title;
}

async function readAnswers({ db, body }: Visit): Promise<string> {
  const ids = body.answers ?? [];
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string") || new Set(ids).size !== ids.length) throw new Refusal(400, "bad_request", "Those answers can’t be read.");
  if (ids.length > MAX_ANSWERS) throw new Refusal(422, "too_many", `A report can hold ${MAX_ANSWERS} answers.`);
  const list = JSON.stringify(ids);
  const found = await db.prepare("SELECT count(*) AS n FROM answers WHERE id IN (SELECT value FROM json_each(?))").bind(list).first<{ n: number }>();
  if (found!.n !== ids.length) throw new Refusal(422, "no_answer", "One of those answers hasn’t been saved.");
  return list;
}
const FILL = "INSERT INTO report_answers (report, position, answer) SELECT reports.id, list.key, list.value FROM reports, json_each(?) AS list WHERE reports.id = ? AND reports.stamp = ?";

export async function create(visit: Visit) {
  const { db, body } = visit, account = await signedIn(visit), id = secret(16), stamp = secret(16);
  const team = body.team ?? null;
  if (team !== null && typeof team !== "string") throw new Refusal(400, "bad_request", "That team can’t be read.");
  const title = await readTitle(visit), answers = await readAnswers(visit), at = visit.now.toISOString();
  if (team) {
    const role = await db.prepare("SELECT role FROM members WHERE team = ? AND account = ?").bind(team, account.id).first<{ role: Role }>();
    if (!role) throw new Refusal(404, "not_found", "There is no team here that you’re in.");
    if (role.role === "viewer") throw new Refusal(403, "not_allowed", "Viewers can’t add reports. Ask a team owner to make you an editor.");
  }
  const [made] = await db.batch<{ id: string }>([
    team
      ? db.prepare("INSERT INTO reports (id, team, title, stamp, updated_at) SELECT ?, team, ?, ?, ? FROM members WHERE team = ? AND account = ? AND role <> 'viewer' AND (SELECT count(*) FROM reports WHERE team = ?) < ? RETURNING id").bind(id, title, stamp, at, team, account.id, team, MAX_REPORTS)
      : db.prepare("INSERT INTO reports (id, owner, title, stamp, updated_at) SELECT ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM reports WHERE owner = ?) < ? RETURNING id").bind(id, account.id, title, stamp, at, account.id, MAX_REPORTS),
    db.prepare(FILL).bind(answers, id, stamp),
  ]);
  if (!made.results.length) throw new Refusal(409, "too_many", `There is room for ${MAX_REPORTS} reports. Delete one first.`);
  return { id };
}

const CHANGED_ELSEWHERE = () => new Refusal(409, "changed", "Someone else changed this report while you had it open. Reload it to see their version.");

export async function update(visit: Visit, id: string) {
  const { db, body } = visit, { account } = await access(visit, id, "edit");
  const title = await readTitle(visit), answers = await readAnswers(visit), stamp = secret(16);
  const [changed] = await db.batch<{ stamp: string }>([
    db.prepare(`UPDATE reports SET title = ?, stamp = ?, updated_at = ? WHERE id = ? AND stamp = ? AND ${CAN_EDIT} RETURNING stamp`).bind(title, stamp, visit.now.toISOString(), id, String(body.stamp), account, account),
    // These only do anything if the line above did. A report with something new in it is checked again.
    db.prepare("UPDATE reports SET checked = 0 WHERE id = ?1 AND stamp = ?2 AND EXISTS (SELECT 1 FROM json_each(?3) WHERE value NOT IN (SELECT answer FROM report_answers WHERE report = ?1))").bind(id, stamp, answers),
    db.prepare("DELETE FROM report_answers WHERE report = ? AND EXISTS (SELECT 1 FROM reports WHERE id = ? AND stamp = ?)").bind(id, id, stamp),
    db.prepare(FILL).bind(answers, id, stamp),
  ]);
  if (!changed.results.length) throw CHANGED_ELSEWHERE();
  return { stamp };
}

/** Swaps a revised answer for the same question answered from the newest figures. The old answer keeps its page. */
export async function refresh(visit: Visit, id: string) {
  const { db, body, now } = visit, { account } = await access(visit, id, "edit");
  const old = await db.prepare("SELECT answers.id, answers.question, answers.query, json_extract(answers.details, '$.doubt') AS doubt FROM report_answers JOIN answers ON answers.id = report_answers.answer WHERE report_answers.report = ? AND answers.id = ?").bind(id, String(body.answer)).first<{ id: string; question: string; query: string; doubt: number | null }>();
  if (!old) throw new Refusal(404, "not_found", "That answer isn’t in this report.");
  const latest = await db.prepare("SELECT max(id) AS id FROM versions").first<{ id: number }>();
  const version = (await readVersion(db, latest!.id))!, query = JSON.parse(old.query) as SavedAnswer["query"];
  const saved = await storeAnswer(db, version, old.question, query, await runOn(db, version, (data) => runQuery(query, data)), now, Boolean(old.doubt));
  if (!("id" in saved.body)) throw new Refusal(saved.status, saved.body.error, saved.body.message);
  const stamp = secret(16), fresh = saved.body.id;
  const [changed] = await db.batch<{ stamp: string }>([
    db.prepare(`UPDATE reports SET stamp = ?, updated_at = ? WHERE id = ? AND stamp = ? AND ${CAN_EDIT} RETURNING stamp`).bind(stamp, now.toISOString(), id, String(body.stamp), account, account),
    // If the new answer is already in the report, the old one is only taken out.
    db.prepare("DELETE FROM report_answers WHERE report = ?1 AND answer = ?2 AND ?2 <> ?3 AND EXISTS (SELECT 1 FROM report_answers WHERE report = ?1 AND answer = ?3) AND EXISTS (SELECT 1 FROM reports WHERE id = ?1 AND stamp = ?4)").bind(id, old.id, fresh, stamp),
    db.prepare("UPDATE report_answers SET answer = ?3 WHERE report = ?1 AND answer = ?2 AND EXISTS (SELECT 1 FROM reports WHERE id = ?1 AND stamp = ?4)").bind(id, old.id, fresh, stamp),
  ]);
  if (!changed.results.length) throw CHANGED_ELSEWHERE();
}

export async function remove(visit: Visit, id: string) {
  const { account } = await access(visit, id, "delete");
  await visit.db.prepare("DELETE FROM reports WHERE id = ? AND (owner = ? OR EXISTS (SELECT 1 FROM members WHERE team = reports.team AND account = ? AND role = 'owner'))").bind(id, account, account).run();
}

/** Turning sharing off kills the link. Turning it on again makes a new one. */
export async function share(visit: Visit, id: string) {
  const { account } = await access(visit, id, "edit");
  const row = await visit.db.prepare(`UPDATE reports SET share = CASE WHEN ? THEN coalesce(share, ?) END WHERE id = ? AND ${CAN_EDIT} RETURNING share`).bind(visit.body.on === true ? 1 : 0, secret(), id, account, account).first<{ share: string | null }>();
  if (!row) throw new Refusal(403, "not_allowed", "You can no longer change this report.");
  return row;
}
