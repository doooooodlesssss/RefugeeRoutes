// Follows one figure through the whole site in a real browser: saved, reported, shared, revised, and corrected.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const QUESTION = "How many Syrians were living in Germany in 2016?";
/** Fails the test if the page logs an error. A 4xx answer that the page handles isn't one. */
function noErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });
  return errors;
}
/** Chrome's own stand-in for Touch ID, so passkeys go through the real browser code. */
async function addTouchId(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
}

test("a figure is saved, shared, revised and corrected", async ({ page, browser, request }) => {
  const errors = noErrors(page);
  await addTouchId(page);

  await page.goto("/?view=desk");
  await page.locator(".signin input").first().fill("Ana");
  await page.getByRole("button", { name: "Make an account" }).click();
  await expect(page.getByText(/^(\w{5}-){5}\w$/)).toBeVisible();
  await page.goto("/?view=desk");
  await page.getByLabel("New report title").fill("Syrians in Germany");
  await page.getByRole("button", { name: "Start a report" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Syrians in Germany" })).toBeVisible();
  const report = page.url();

  await page.goto("/");
  await page.getByLabel("Ask the data a question").fill(QUESTION);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByRole("button", { name: "Save this answer" }).click();
  await page.getByRole("link", { name: "Open saved answer" }).click();
  await expect(page.getByText("There were 375,122 refugees from Syria")).toBeVisible();
  const answer = new URL(page.url()).searchParams.get("answer")!;

  const read = await (await page.request.get(`/api/desk/reports/${new URL(report).searchParams.get("id")}`)).json();
  const headers = { origin: new URL(report).origin };
  expect((await page.request.put(`/api/desk/reports/${read.id}`, { headers, data: { title: read.title, answers: [answer], stamp: read.stamp } })).ok()).toBe(true);
  const { share } = await (await page.request.post(`/api/desk/reports/${read.id}/share`, { headers, data: { on: true } })).json();

  // Someone without an account.
  const visitor = await (await browser.newContext()).newPage(), visitorErrors = noErrors(visitor);
  await visitor.goto(`/?view=shared&id=${share}`);
  await expect(visitor.getByText("There were 375,122 refugees from Syria")).toBeVisible();
  expect((await visitor.request.get(`/api/desk/reports/${read.id}`)).status()).toBe(401);

  // UNHCR revises the figure, and the scheduled job runs.
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "refugee-routes", "--local", "--yes", "--file", "version-2.sql"], { cwd: process.env.E2E_DIR, env: { ...process.env, CI: "1" }, stdio: "ignore" });
  const runJob = () => request.get(`http://localhost:${process.env.E2E_JOB_PORT}/__scheduled?cron=*+*+*+*+*`);
  await expect.poll(async () => (await runJob().catch(() => null))?.ok(), { timeout: 20_000 }).toBe(true);
  for (let i = 0; i < 2; i++) expect((await runJob()).ok()).toBe(true);
  expect(await (await page.request.get("/api/health")).json()).toMatchObject({ ok: true, version: 2, lastError: null });

  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "The figure in your report changed." })).toBeVisible();
  await page.getByRole("link", { name: "See what changed" }).click();
  await expect(page.getByText("There were 376,122 refugees from Syria")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText("The figure has changed since this was saved.")).toBeVisible();

  await page.goto(report);
  await page.getByRole("button", { name: `Use the new figure: ${QUESTION}` }).click();
  await expect(page.getByText("The figure has changed since this was saved.")).toHaveCount(0);
  await expect(page.getByText("There were 376,122 refugees from Syria")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText("There were 376,122 refugees from Syria")).toBeVisible();
  expect([...errors, ...visitorErrors]).toEqual([]);
});

test("every page opens, fits a phone and logs no errors", async ({ page }) => {
  const errors = noErrors(page);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const view of ["map", "carry", "changes", "scorecard", "desk", "about", "design"]) {
    await page.goto(`/?view=${view}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), view).toBeLessThanOrEqual(375);
  }
  expect(errors).toEqual([]);
});
