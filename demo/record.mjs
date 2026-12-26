/* global document, addEventListener, scrollY, scrollTo, requestAnimationFrame */
// Records the demo in Chrome on a private copy of the site, then puts it together with macOS's own voice and video tools.
// Run `npm run demo` on a Mac with Chrome. It takes about three minutes. Only the AI's reading of one public question comes from the live site; nothing is saved there.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { RATE, SCENES, VOICE } from "./script.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), work = process.env.DEMO_DIR ?? mkdtempSync(join(tmpdir(), "refugee-demo-"));
const LIVE = "https://refugee-routes.pages.dev", PORT = 8796, JOB = 8797, SITE = `http://localhost:${PORT}`, HZ = 44100, GAP = 0.35;
const copy = mkdtempSync(join(tmpdir(), "refugee-site-")), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(join(work, "frames"), { recursive: true });

// The voice first, so each scene lasts as long as its words.
const samples = (file) => { const b = readFileSync(file), at = b.indexOf("data") + 8; return b.subarray(at, at + b.readUInt32LE(at - 4)); };
for (const scene of SCENES) {
  let at = 0;
  scene.spoken = scene.lines.map((text, i) => {
    const file = join(work, `${scene.id}-${i}.wav`);
    execFileSync("say", ["-v", VOICE, "-r", String(RATE), `--data-format=LEI16@${HZ}`, "-o", file, scene.say?.[i] ?? text]);
    const pcm = samples(file), start = at;
    at += pcm.length / 2 / HZ + GAP;
    return { text, pcm, start, end: at };
  });
  scene.length = at;
}

const site = spawn(process.execPath, ["e2e/serve.mjs"], { cwd: root, env: { ...process.env, E2E_DIR: copy, E2E_PORT: String(PORT), E2E_JOB_PORT: String(JOB) }, stdio: "ignore" });
const stuck = setTimeout(() => { console.error("stopped after four minutes"); site.kill("SIGTERM"); process.exit(1); }, 240_000);
let browser;
try {
  for (let i = 0; ; i++) { if ((await fetch(SITE).catch(() => null))?.ok) break; if (i > 120) throw new Error("the copy of the site didn't start"); await sleep(500); }
  browser = await chromium.launch({ channel: "chrome" });
  // Full size, with the page zoomed so text is easy to read on a small player.
  const context = await browser.newContext({ baseURL: SITE, viewport: { width: 1920, height: 960 }, colorScheme: "light" });
  await context.route("**/api/ask", async (route) => {
    const res = await fetch(`${LIVE}/api/ask`, { method: "POST", headers: { "content-type": "application/json", origin: LIVE }, body: route.request().postData() });
    await route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  // Recordings don't include the pointer, so the page draws one.
  await context.addInitScript(() => addEventListener("DOMContentLoaded", () => {
    document.documentElement.style.zoom = "1.5";
    const dot = document.createElement("div");
    Object.assign(dot.style, { position: "fixed", left: 0, top: 0, width: "32px", height: "32px", margin: "-16px 0 0 -16px", borderRadius: "50%", background: "rgba(20,24,32,.35)", border: "2px solid #fff", boxShadow: "0 0 0 1px rgba(20,24,32,.6)", zoom: 1 / 1.5, zIndex: 99999, pointerEvents: "none", transform: `translate(${sessionStorage.mx ?? 1350}px,${sessionStorage.my ?? 840}px)` });
    document.documentElement.append(dot);
    addEventListener("mousemove", (e) => { [sessionStorage.mx, sessionStorage.my] = [e.clientX, e.clientY]; dot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener("mousedown", () => { dot.style.background = "rgba(190,20,110,.75)"; }, true);
    addEventListener("mouseup", () => setTimeout(() => { dot.style.background = "rgba(20,24,32,.35)"; }, 180), true);
  }));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

  // Off camera: an account with an empty report.
  await page.goto("/?view=desk");
  await page.locator(".signin input").first().fill("Demo");
  await page.getByRole("button", { name: "Make an account" }).click();
  await page.getByText(/^(\w{5}-){5}\w$/).waitFor();
  await page.goto("/?view=desk");
  await page.getByLabel("New report title").fill("Syrians in Germany");
  await page.getByRole("button", { name: "Start a report" }).click();
  await page.getByRole("heading", { level: 1, name: "Syrians in Germany" }).waitFor();

  // The camera only runs during scenes, so loading between them is cut.
  const frames = [], captions = [], sound = [];
  let clock = 0, started = 0, rolling = false, mouse = [1350, 840];
  const now = () => clock + (performance.now() - started) / 1000;
  const keep = (data, t) => {
    const file = join(work, "frames", `${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64")); frames.push({ file, t });
  };
  // Chrome sends a picture whenever the page changes, including while a new page opens.
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => { if (rolling) keep(data, now()); cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined); });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 960 });
  const scene = async (id, act) => {
    const s = SCENES.find((x) => x.id === id);
    for (const l of s.spoken) { captions.push({ text: l.text, note: s.note ?? "", start: clock + l.start, end: clock + l.end }); sound.push({ pcm: l.pcm, at: clock + l.start }); }
    keep((await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 })).data, clock);
    started = performance.now(); rolling = true;
    const until = (seconds) => sleep(Math.max(0, seconds * 1000 - (performance.now() - started)));
    await act(until, s);
    await until(s.length + 0.25);
    clock = now(); rolling = false;
    console.log(id, "ends at", clock.toFixed(1));
  };
  const glide = async (target) => {
    const box = await target.boundingBox(), [x0, y0] = mouse, x = box.x + Math.min(box.width / 2, 240), y = box.y + box.height / 2;
    for (let i = 1; i <= 24; i++) { const k = i / 24, e = k * k * (3 - 2 * k); await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e); await sleep(14); }
    mouse = [x, y];
  };
  const press = async (target) => { await glide(target); await page.mouse.down(); await sleep(90); await page.mouse.up(); };
  const scroll = async (to, ms = 900) => { await page.evaluate(([to, ms]) => new Promise((done) => { const from = scrollY, t0 = performance.now(); const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = k * k * (3 - 2 * k); scrollTo({ top: from + (to - from) * e, behavior: "instant" }); if (k < 1) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); }), [to, ms]); };
  const topOf = (target) => target.evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const open = async (path) => { await page.goto(path); await page.getByRole("heading", { level: 1 }).waitFor(); await page.waitForLoadState("networkidle"); await page.evaluate(() => document.fonts.ready); };
  const ask = async (question) => {
    const box = page.getByLabel("Ask the data a question");
    await press(box); await box.pressSequentially(question, { delay: 38 });
    await press(page.getByRole("button", { name: "Ask", exact: true }));
  };

  await open("/");
  const mapTop = async () => (await topOf(page.locator(".headline"))) - 16;
  await scene("gap", async (until, s) => { await until(s.spoken[1].start - 0.6); await scroll(await mapTop()); });
  await scene("switch", async (until, s) => { await until(s.spoken[2].start - 0.8); await press(page.getByRole("switch")); });
  await open("/");
  await scene("ask", async (until, s) => {
    await ask("How many Venezuelans are in Colombia?");
    await page.locator(".answer-line").waitFor();
    await until(s.spoken[2].start + 1.2);
    await press(page.getByText("Show the rows behind this"));
    await sleep(300); await scroll((await topOf(page.locator(".answer"))) - 24);
  });
  await open("/?view=carry");
  await scene("carry", async (until, s) => { await until(s.spoken[1].start); await glide(page.locator(".carry-list").nth(1).getByRole("button").first()); });
  await open("/");
  await scene("save", async () => {
    await ask("How many Syrians were living in Germany in 2016?");
    await press(page.getByRole("button", { name: "Save this answer" }));
    const link = page.getByRole("link", { name: "Open saved answer" });
    await link.waitFor(); await sleep(250); await press(link);
    const add = page.getByRole("button", { name: "Add", exact: true });
    await add.waitFor(); await sleep(500); await press(add);
    await page.getByRole("link", { name: "Added. Open the report" }).waitFor(); await sleep(700);
  });

  // Off camera: the made-up revision is published and the real job runs.
  execFileSync(process.execPath, [join(root, "node_modules/wrangler/bin/wrangler.js"), "d1", "execute", "refugee-routes", "--local", "--yes", "--file", "version-2.sql"], { cwd: copy, env: { ...process.env, CI: "1" }, stdio: "ignore" });
  for (let ok = 0, i = 0; ok < 3; i++) { if ((await fetch(`http://localhost:${JOB}/__scheduled?cron=*+*+*+*+*`).catch(() => null))?.ok) ok++; else await sleep(500); if (i > 60) throw new Error("the job didn't run"); }
  await open("/");
  await page.getByText("The figure in your report changed.").waitFor();
  await scene("alert", async (until, s) => {
    await until(s.spoken[1].start - 1.4);
    await press(page.getByRole("link", { name: "See what changed" }));
    await page.locator(".alerts").waitFor();
  });
  // Off camera: read the alert, so its bar is gone, and move the pointer out of the way.
  await page.getByRole("button", { name: "Mark as read: Syrians in Germany" }).click();
  await page.locator(".alerts").waitFor({ state: "detached" });
  await open("/?view=scorecard");
  mouse = [1840, 620]; await page.mouse.move(...mouse);
  await scene("score", async (until, s) => { await until(s.spoken[1].start + 2.2); await scroll((await topOf(page.locator(".detail", { hasText: "AI writes a query, unseen" }))) - 24, 1200); });
  await open("/?hidden=1");
  await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), await mapTop());
  await scene("end", async (until, s) => { await until(s.length + 1.2); });

  const track = Buffer.alloc(Math.ceil(clock * HZ) * 2);
  for (const { pcm, at } of sound) pcm.copy(track, Math.round(at * HZ) * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + track.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(HZ, 24); head.writeUInt32LE(HZ * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(track.length, 40);
  writeFileSync(join(work, "voice.wav"), Buffer.concat([head, track]));
  writeFileSync(join(work, "edit.json"), JSON.stringify({ frames, captions, length: clock }));
  console.log(`${frames.length} frames, ${(frames.length / clock).toFixed(0)} a second`);
} finally { clearTimeout(stuck); await browser?.close(); site.kill("SIGTERM"); }

const out = join(root, "public/demo.mp4");
execFileSync("swift", [join(root, "demo/assemble.swift"), work, out, join(root, "docs/demo.jpg")], { stdio: "inherit" });
console.log("made", out);
