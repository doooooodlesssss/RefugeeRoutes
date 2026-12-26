// Signs in with a software passkey and calls the real server code, one person at a time and all at once.
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../server/accounts.ts";
import { saveAnswer, type SavedAnswer } from "../server/answers.ts";
import { COOKIE, handle } from "../server/desk.ts";
import type { Report, SharedReport } from "../server/reports.ts";
import type { Team } from "../server/teams.ts";
import { Dataset } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { rulesQuery } from "../shared/rules.ts";
import { Authenticator } from "./authenticator.ts";
import { newDatabase, raw } from "./database.ts";

const data = new Dataset(raw), names = new CountryNames(data), SITE = "https://site.test";
let sqlite: DatabaseSync, db: ReturnType<typeof newDatabase>["db"], now: Date, answers: string[];
const minutes = (n: number) => { now = new Date(now.getTime() + n * 60_000); };
const count = (table: string) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n;

class Person {
  cookie = ""; code = ""; id = "";
  device = new Authenticator(SITE);
  async call<T = Record<string, never>>(method: string, path: string, body?: unknown, headers: Record<string, string> = { origin: SITE }) {
    const res = await handle(new Request(`${SITE}/api/desk/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { ...headers, cookie: `other=1; ${this.cookie}` } }), path, db, now);
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    return { status: res.status, set, body: (await res.json()) as T & { error?: string; message?: string } };
  }
  async ok<T = Record<string, never>>(method: string, path: string, body?: unknown) { const r = await this.call<T>(method, path, body); expect(r.body.message, path).toBeUndefined(); expect(r.status).toBe(200); return r.body; }
  async passkey(start: Record<string, unknown>, origin?: string, device = this.device) {
    const { creating, options } = await this.ok<{ creating: boolean; options: never }>("POST", "passkey/begin", start);
    return this.call<{ recoveryCode?: string }>("POST", "passkey/finish", { response: creating ? await device.create(options, origin) : await device.get(options, origin) });
  }
}
async function join(name: string) {
  const p = new Person(), { status, body } = await p.passkey({ purpose: "new", name });
  expect(status).toBe(200);
  p.code = body.recoveryCode!; p.id = (await p.ok<Me>("GET", "me")).account!.id;
  return p;
}
async function newTeam(owner: Person, ...others: [Person, string][]) {
  const { id } = await owner.ok<{ id: string }>("POST", "teams", { name: "Field desk" });
  for (const [person, role] of others) await person.ok("POST", "invites/accept", await owner.ok("POST", `teams/${id}/invites`, { role }));
  return id;
}
const newReport = async (p: Person, team?: string) => (await p.ok<{ id: string }>("POST", "reports", { title: "Syrians in Germany", team, answers: answers.slice(0, 2) })).id;

beforeEach(async () => {
  ({ sqlite, db } = newDatabase());
  now = new Date("2027-01-04T10:00:00Z");
  answers = [];
  for (const question of ["How many Syrians were living in Germany in 2016?", "How many Afghans are in Iran?", "How many Venezuelans are in Colombia?"]) {
    answers.push(((await saveAnswer(db, { question, query: rulesQuery(question, names, data.to), version: 1 }, now)).body as SavedAnswer).id);
  }
});

describe("signing in", () => {
  it("makes an account, signs out, and signs in again with the same passkey", async () => {
    const ana = await join("Ana");
    await ana.ok("POST", "signout");
    expect((await ana.ok<Me>("GET", "me")).account).toBeNull();
    const back = await ana.passkey({ purpose: "signin" });
    expect(back.set).toMatch(/^__Host-session=[a-z2-7]{40}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    expect((await ana.ok<Me>("GET", "me")).account).toEqual({ id: ana.id, name: "Ana" });
  });
  it("turns away the wrong website, a missing fingerprint check, a changed signature and a stranger's passkey", async () => {
    const ana = await join("Ana");
    expect((await ana.passkey({ purpose: "signin" }, "https://fake.test")).status).toBe(401);
    expect((await new Person().passkey({ purpose: "new", name: "Eve" }, "https://fake.test")).status).toBe(401);
    expect((await new Person().passkey({ purpose: "new", name: "Eve" }, undefined, new Authenticator(SITE, false))).status).toBe(401);
    const { options } = await ana.ok<{ options: never }>("POST", "passkey/begin", { purpose: "signin" });
    const response = await ana.device.get(options);
    response.response.signature = `${response.response.signature.slice(0, -4)}AAAA`;
    expect((await ana.call("POST", "passkey/finish", { response })).status).toBe(401);
    const stranger = new Authenticator(SITE);
    await stranger.create({ rp: { id: "site.test", name: "" }, user: { id: "x", name: "", displayName: "" }, challenge: "x", pubKeyCredParams: [] });
    expect((await new Person().passkey({ purpose: "signin" }, undefined, stranger)).body.error).toBe("unknown_passkey");
    expect(count("accounts")).toBe(1);
  });
  it("only accepts each challenge once, and for five minutes", async () => {
    const ana = await join("Ana"), start = () => ana.ok<{ options: never }>("POST", "passkey/begin", { purpose: "signin" });
    const response = await ana.device.get((await start()).options);
    expect((await ana.call("POST", "passkey/finish", { response })).status).toBe(200);
    // Apple's passkeys don't count how often they're used, so the count can't be what stops a replay.
    sqlite.exec("UPDATE passkeys SET counter = 0");
    expect((await ana.call("POST", "passkey/finish", { response })).body.error).toBe("too_late");
    // Nor can someone change what a challenge was for, or make their own.
    const [mine, theirs] = [(await start()).options as { challenge: string }, { challenge: btoa(`${"0".repeat(64)}{}`).replace(/=+$/, "") }];
    const altered = btoa(atob(mine.challenge.replace(/-/g, "+").replace(/_/g, "/")).replace("signin", "confirm")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    for (const challenge of [altered, theirs.challenge]) expect((await ana.call("POST", "passkey/finish", { response: await ana.device.get({ ...mine, challenge } as never) })).body.error).toBe("too_late");
    const late = await ana.device.get((await start()).options);
    minutes(6);
    expect((await ana.call("POST", "passkey/finish", { response: late })).body.error).toBe("too_late");
  });
  it("ends sessions after 30 days, and everywhere at once when asked", async () => {
    const ana = await join("Ana"), laptop = new Person();
    laptop.device = ana.device;
    await laptop.passkey({ purpose: "signin" });
    await ana.ok("POST", "signout/everywhere");
    expect((await laptop.ok<Me>("GET", "me")).account).toBeNull();
    await laptop.passkey({ purpose: "signin" });
    minutes(60 * 24 * 30 + 1);
    expect((await laptop.call("POST", "teams", { name: "Late" })).status).toBe(401);
  });
  it("lets a recovery code in once, replaces it, and signs out every other device", async () => {
    const ana = await join("Ana"), phone = new Person();
    const back = await phone.passkey({ purpose: "recover", code: ` ${ana.code.toUpperCase().replaceAll("-", " ")}` });
    expect(back.status).toBe(200);
    expect((await phone.ok<Me>("GET", "me")).account!.id).toBe(ana.id);
    expect((await ana.ok<Me>("GET", "me")).account).toBeNull();
    expect((await phone.call("POST", "passkey/begin", { purpose: "recover", code: ana.code })).body.error).toBe("wrong_code");
    expect(back.body.recoveryCode).not.toBe(ana.code);
  });
  it("can't use one recovery code twice at the same moment", async () => {
    const ana = await join("Ana"), a = new Person(), b = new Person();
    const [one, two] = await Promise.all([a, b].map((p) => p.ok<{ options: never }>("POST", "passkey/begin", { purpose: "recover", code: ana.code })));
    const done = [await a.call("POST", "passkey/finish", { response: await a.device.create(one.options) }), await b.call("POST", "passkey/finish", { response: await b.device.create(two.options) })];
    expect(done.map((d) => d.status)).toEqual([200, 401]);
    expect((await b.ok<Me>("GET", "me")).account).toBeNull();
    expect(count("passkeys")).toBe(2);
  });
  it("asks for the passkey again before risky changes, and only the right person's counts", async () => {
    const ana = await join("Ana"), ben = await join("Ben");
    minutes(11);
    for (const [method, path, body] of [["DELETE", "me"], ["POST", "recovery"], ["DELETE", "passkeys/x"], ["POST", "passkey/begin", { purpose: "add" }]] as const) expect((await ana.call(method, path, body)).body.error, path).toBe("confirm");
    const { options } = await ana.ok<{ options: never }>("POST", "passkey/begin", { purpose: "confirm" });
    expect((await ben.call("POST", "passkey/finish", { response: await ana.device.get(options) })).status).toBe(401);
    expect((await ana.passkey({ purpose: "confirm" })).status).toBe(200);
    expect((await ana.passkey({ purpose: "add" }, undefined, new Authenticator(SITE))).status).toBe(200);
    const { passkeys } = await ana.ok<Me>("GET", "me");
    expect(passkeys).toHaveLength(2);
    expect((await ben.passkey({ purpose: "confirm" })).status).toBe(200);
    expect((await ben.call("DELETE", `passkeys/${passkeys[0].id}`)).status).toBe(409);
    await ana.ok("DELETE", `passkeys/${passkeys[0].id}`);
    expect((await ana.call("DELETE", `passkeys/${passkeys[1].id}`)).body.error).toBe("last_passkey");
  });
  it("stores a name and nothing that could sign in or identify anyone", async () => {
    const ana = await join("Ana"), team = await newTeam(ana), { token } = await ana.ok<{ token: string }>("POST", `teams/${team}/invites`, { role: "viewer" });
    const columns = sqlite.prepare("SELECT name FROM pragma_table_info('accounts')").all().map((c) => c.name);
    expect(columns).toEqual(["id", "name", "recovery", "created_at"]);
    const everything = JSON.stringify(["accounts", "passkeys", "sessions", "invites", "used_challenges"].map((t) => sqlite.prepare(`SELECT * FROM ${t}`).all()));
    for (const secret of [ana.code, ana.code.replaceAll("-", ""), ana.cookie.split("=")[1], token]) { expect(secret.length).toBeGreaterThan(20); expect(everything).not.toContain(secret); }
    for (const name of ["a@b.org", "+49 170 1234567", "0 1 2 3 4 5", "www/x", "<b>", "", " ", "x".repeat(41), "a\u202Eb", 5]) expect((await new Person().call("POST", "passkey/begin", { purpose: "new", name })).status, String(name)).toBe(422);
    expect((await new Person().call("POST", "passkey/begin", { purpose: "new", name: "Zoë O’Neill-محمد 2" })).status).toBe(200);
  });
});

describe("who can do what", () => {
  it("follows one table for every role", async () => {
    const people = { owner: await join("Olga"), editor: await join("Eli"), viewer: await join("Vic"), outsider: await join("Out"), nobody: new Person() };
    const team = await newTeam(people.owner, [people.editor, "editor"], [people.viewer, "viewer"]);
    const spare = await join("Sam");
    const report = await newReport(people.editor, team);
    const stamp = async () => (await people.owner.ok<Report>("GET", `reports/${report}`)).stamp;
    const T = `teams/${team}`, R = `reports/${report}`;
    type Try = [string, (p: Person) => ReturnType<Person["call"]>, owner: number, editor: number, viewer: number];
    const table: Try[] = [
      ["read the team", (p) => p.call("GET", T), 200, 200, 200],
      ["read a report", (p) => p.call("GET", R), 200, 200, 200],
      ["add a report", (p) => p.call("POST", "reports", { title: "Syria", team }), 200, 200, 403],
      ["change a report", async (p) => p.call("PUT", R, { title: "Syria update", answers, stamp: await stamp() }), 200, 200, 403],
      ["share a report", (p) => p.call("POST", `${R}/share`, { on: true }), 200, 200, 403],
      ["rename the team", (p) => p.call("PATCH", T, { name: "Desk" }), 200, 403, 403],
      ["invite someone", (p) => p.call("POST", `${T}/invites`, { role: "viewer" }), 200, 403, 403],
      ["cancel invitations", (p) => p.call("DELETE", `${T}/invites`), 200, 403, 403],
      ["change a role", (p) => p.call("PATCH", `${T}/members/${people.viewer.id}`, { role: "viewer" }), 200, 403, 403],
    ];
    for (const [what, attempt, owner, editor, viewer] of table) {
      const got = [];
      for (const p of Object.values(people)) got.push((await attempt(p)).status);
      expect(got, what).toEqual([owner, editor, viewer, 404, 401]);
    }
    // These can only work once, so everyone who must be refused goes first.
    for (const [what, attempt] of [
      ["remove a member", (p: Person) => p.call("DELETE", `${T}/members/${spare.id}`)],
      ["delete a report", (p: Person) => p.call("DELETE", R)],
      ["delete the team", (p: Person) => p.call("DELETE", T)],
    ] as const) {
      if (what === "remove a member") await spare.ok("POST", "invites/accept", await people.owner.ok("POST", `${T}/invites`, { role: "viewer" }));
      const got = [];
      for (const p of [people.nobody, people.outsider, people.viewer, people.editor, people.owner]) got.push((await attempt(p)).status);
      expect(got, what).toEqual([401, 404, 403, 403, 200]);
    }
    expect([count("reports"), count("report_answers"), count("members"), count("invites")]).toEqual([0, 0, 0, 0]);
  });
  it("keeps a personal report to its owner, even from their own team", async () => {
    const ana = await join("Ana"), ben = await join("Ben");
    await newTeam(ana, [ben, "editor"]);
    const id = await newReport(ana), { stamp } = await ana.ok<Report>("GET", `reports/${id}`);
    for (const attempt of [ben.call("GET", `reports/${id}`), ben.call("PUT", `reports/${id}`, { title: "Syria", answers: [], stamp }), ben.call("DELETE", `reports/${id}`), ben.call("POST", `reports/${id}/share`, { on: true })]) expect((await attempt).status).toBe(404);
    expect((await ben.ok<Me>("GET", "me")).reports).toEqual([]);
    expect((await ana.ok<Me>("GET", "me")).reports).toMatchObject([{ id, title: "Syrians in Germany", shared: false, canEdit: true, answers: 2 }]);
  });
  it("stops someone the moment they're removed or lose a role", async () => {
    const ana = await join("Ana"), ben = await join("Ben"), team = await newTeam(ana, [ben, "editor"]), id = await newReport(ben, team);
    await ana.ok("PATCH", `teams/${team}/members/${ben.id}`, { role: "viewer" });
    expect((await ben.call("POST", `reports/${id}/share`, { on: true })).status).toBe(403);
    await ana.ok("DELETE", `teams/${team}/members/${ben.id}`);
    expect((await ben.call("GET", `reports/${id}`)).status).toBe(404);
    // The report belongs to the team, so it stays.
    expect((await ana.ok<Report>("GET", `reports/${id}`)).answers).toHaveLength(2);
  });
  it("always leaves a team with an owner, even if two owners go at once", async () => {
    const ana = await join("Ana"), ben = await join("Ben"), team = await newTeam(ana, [ben, "editor"]), member = (p: Person) => `teams/${team}/members/${p.id}`;
    expect((await ana.call("DELETE", member(ana))).body.error).toBe("last_owner");
    expect((await ana.call("PATCH", member(ana), { role: "viewer" })).body.error).toBe("last_owner");
    expect((await ana.call("DELETE", "me")).body.error).toBe("last_owner");
    await ana.ok("PATCH", member(ben), { role: "owner" });
    const left = await Promise.all([ana.call("DELETE", member(ana)), ben.call("DELETE", member(ben))]);
    expect(left.map((l) => l.status).sort()).toEqual([200, 409]);
    expect(sqlite.prepare("SELECT role FROM members").all()).toEqual([{ role: "owner" }]);
  });
});

describe("invitations", () => {
  it("show the team first, work once, and stop after a week", async () => {
    const ana = await join("Ana"), ben = await join("Ben"), cat = await join("Cat"), team = await newTeam(ana);
    const first = await ana.ok<{ token: string }>("POST", `teams/${team}/invites`, { role: "editor" });
    expect(await new Person().ok("POST", "invites/look", first)).toEqual({ name: "Field desk", role: "editor" });
    expect((await new Person().call("POST", "invites/accept", first)).status).toBe(401);
    // Opening your own link doesn't use it up.
    await ana.ok("POST", "invites/accept", first);
    const both = await Promise.all([ben.call("POST", "invites/accept", first), cat.call("POST", "invites/accept", first)]);
    expect(both.map((b) => b.status).sort()).not.toEqual([200, 200]);
    expect(count("members")).toBe(2);
    const second = await ana.ok("POST", `teams/${team}/invites`, { role: "viewer" });
    minutes(60 * 24 * 7 + 1);
    expect((await cat.call("POST", "invites/accept", second)).body.error).toBe("no_invite");
    expect((await ana.call("POST", `teams/${team}/invites`, { role: "owner" })).status).toBe(400);
  });
  it("stop working when someone is removed or stops being an owner, in case they kept a link", async () => {
    const ana = await join("Ana"), ben = await join("Ben"), team = await newTeam(ana, [ben, "editor"]);
    await ana.ok("PATCH", `teams/${team}/members/${ben.id}`, { role: "owner" });
    const kept = await ben.ok("POST", `teams/${team}/invites`, { role: "editor" });
    await ana.ok("DELETE", `teams/${team}/members/${ben.id}`);
    expect((await ben.call("POST", "invites/accept", kept)).status).toBe(404);
  });
});

describe("reports", () => {
  it("keep their answers in order, with the saved figures", async () => {
    const ana = await join("Ana"), id = await newReport(ana), before = await ana.ok<Report>("GET", `reports/${id}`);
    const order = [answers[2], answers[0]];
    await ana.ok("PUT", `reports/${id}`, { title: "Key facts: Syrians & Venezuelans, 2016–2025", answers: order, stamp: before.stamp });
    const after = await ana.ok<Report>("GET", `reports/${id}`);
    expect(after.answers.map((a) => a.id)).toEqual(order);
    expect(after.answers[1]).toMatchObject({ figure: 375122, version: 1, downloaded: "2026-12-26" });
  });
  it("don't let one person overwrite another's edit", async () => {
    const ana = await join("Ana"), ben = await join("Ben"), id = await newReport(ana, await newTeam(ana, [ben, "editor"]));
    const { stamp } = await ben.ok<Report>("GET", `reports/${id}`);
    await ana.ok("PUT", `reports/${id}`, { title: "Syria", answers: [answers[0]], stamp });
    expect((await ben.call("PUT", `reports/${id}`, { title: "Iran", answers, stamp })).body.error).toBe("changed");
    const now = await ana.ok<Report>("GET", `reports/${id}`);
    expect([now.title, now.answers.length]).toEqual(["Syria", 1]);
  });
  it("can't name or describe a person", async () => {
    const ana = await join("Ana");
    for (const title of ["Ahmed in Germany", "ahmed", "Syria 01701234567", "Syria a@b.org", "https://x.example", "Case of a girl aged nine", "<i>Syria</i>", "", "refugees ".repeat(20)]) expect((await ana.call("POST", "reports", { title })).status, title).toBe(422);
    for (const title of ["Refugee briefing", "Quarterly update: Sudan and Chad", "Who hosts the most refugees?"]) await ana.ok("POST", "reports", { title });
    const columns = ["reports", "report_answers"].flatMap((t) => sqlite.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((c) => c.name));
    expect(columns).toEqual(["id", "owner", "team", "title", "share", "stamp", "updated_at", "checked", "report", "position", "answer"]);
  });
  it("can only hold saved answers, each once, up to 50", async () => {
    const ana = await join("Ana"), attempt = async (list: unknown) => (await ana.call("POST", "reports", { title: "Syria", answers: list })).status;
    expect(await attempt(["nothere"])).toBe(422);
    expect(await attempt([answers[0], answers[0]])).toBe(400);
    expect(await attempt("x")).toBe(400);
    expect(await attempt(Array.from({ length: 51 }, (_, i) => String(i)))).toBe(422);
    expect(count("reports")).toBe(0);
  });
  it("are public only while they're shared, and never say who made them", async () => {
    const ana = await join("Ana"), id = await newReport(ana, await newTeam(ana)), reader = new Person();
    const { share } = await ana.ok<{ share: string }>("POST", `reports/${id}/share`, { on: true });
    expect((await ana.ok<{ share: string }>("POST", `reports/${id}/share`, { on: true })).share).toBe(share);
    const open = await reader.ok<SharedReport>("GET", `shared/${share}`);
    expect(Object.keys(open).sort()).toEqual(["answers", "title", "updated_at"]);
    expect(JSON.stringify(open)).not.toMatch(/Ana|Field desk/);
    expect(JSON.stringify(open)).not.toContain(id);
    expect((await reader.call("GET", `reports/${id}`)).status).toBe(401);
    await ana.ok("POST", `reports/${id}/share`, { on: false });
    expect((await reader.call("GET", `shared/${share}`)).status).toBe(404);
    expect((await ana.ok<{ share: string }>("POST", `reports/${id}/share`, { on: true })).share).not.toBe(share);
  });
});

describe("deleting an account", () => {
  it("removes everything of theirs, and leaves shared teams alone", async () => {
    const ana = await join("Ana"), ben = await join("Ben"), shared = await newTeam(ana, [ben, "editor"]);
    await newTeam(ben);
    const theirs = await newReport(ben), team = await newReport(ben, shared);
    const link = (await ben.ok<{ share: string }>("POST", `reports/${theirs}/share`, { on: true })).share;
    await ben.ok("DELETE", "me");
    expect((await ana.call("GET", `shared/${link}`)).status).toBe(404);
    expect((await ana.ok<Team>("GET", `teams/${shared}`)).members.map((m) => m.name)).toEqual(["Ana"]);
    expect((await ana.ok<Report>("GET", `reports/${team}`)).title).toBe("Syrians in Germany");
    expect([count("accounts"), count("passkeys"), count("sessions"), count("teams"), count("reports")]).toEqual([1, 1, 1, 1, 1]);
    expect((await ben.passkey({ purpose: "signin" })).body.error).toBe("unknown_passkey");
  });
});

describe("every request", () => {
  it("must come from the site to change anything", async () => {
    const ana = await join("Ana");
    for (const headers of [{}, { origin: "https://elsewhere.test" }, { origin: "null" }, { origin: "http://site.test" }]) expect((await ana.call("POST", "teams", { name: "X" }, headers as Record<string, string>)).body.error).toBe("wrong_origin");
    expect(count("teams")).toBe(0);
  });
  it("gets a plain answer for nonsense, and for a broken database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ana = await join("Ana");
    expect((await ana.call("GET", "nothing")).status).toBe(404);
    expect((await ana.call("PUT", "me", {})).status).toBe(405);
    expect((await ana.call("POST", "teams", [])).status).toBe(400);
    expect((await ana.call("POST", "teams", { name: "x".repeat(30_000) })).status).toBe(413);
    for (const response of [undefined, null, {}, { id: 5, response: {} }, { id: "x", response: { clientDataJSON: "e30" } }]) expect((await ana.call("POST", "passkey/finish", { response })).status).toBe(401);
    for (const purpose of [undefined, "admin", {}]) expect((await ana.call("POST", "passkey/begin", { purpose })).status).toBe(400);
    const res = await handle(new Request(`${SITE}/api/desk/me`, { headers: { cookie: `${COOKIE}=x` } }), "me", { ...db, prepare: () => { throw new Error("secret detail"); } }, now);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).not.toContain("secret");
  });
  it("finds rows with an index, never by reading a whole table", async () => {
    const ana = await join("Ana"), team = await newTeam(ana), id = await newReport(ana, team);
    db.asked.length = 0;
    await ana.ok("GET", "me"); await ana.ok("GET", `reports/${id}`); await ana.ok("GET", `teams/${team}`); await ana.passkey({ purpose: "signin" }); await ana.ok("DELETE", `reports/${id}`);
    for (const { sql, values } of db.asked) {
      const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values).map((r) => String(r.detail));
      // Counting sign-ins in progress reads that one small table, which holds 1,000 rows at most.
      expect(plan.filter((p) => p.startsWith("SCAN") && !/challenges|CONSTANT ROW|json_each/.test(p)), sql).toEqual([]);
    }
  });
});
