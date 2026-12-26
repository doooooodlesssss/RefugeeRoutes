// Scores a system on the question sets and updates the public scorecard.
//   npm run eval                                          rules only, no key needed
//   npm run eval -- --system query --provider cloudflare  model writes the query
//   npm run eval -- --system prompt --provider cloudflare the old chatbot's method
//   add --set held-out for the final score. Don't change the prompt or rules after looking at it.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Dataset } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { buildPrompt } from "../shared/prompt.ts";
import { interpret, RAW_QUERY_SCHEMA, type Interpretation, type RawQuery } from "../shared/query.ts";
import { rulesQuery } from "../shared/rules.ts";
import { baselineOutcome, baselinePrompt, BASELINE_SCHEMA } from "./baseline.ts";
import { fullQuery, isRight, outcomeOf, sameQuery, type Outcome, type Question } from "./grade.ts";
import { askModel, missingKeys, providerModel, type Provider } from "./models.ts";

const { values: args } = parseArgs({ options: {
  system: { type: "string", default: "rules" }, provider: { type: "string", default: "cloudflare" }, set: { type: "string", default: "dev" },
} });
const system = args.system as "rules" | "query" | "prompt";
const provider = args.provider as Provider;
const set = args.set as "dev" | "held-out";
if (!["rules", "query", "prompt"].includes(system) || !["cloudflare", "gemini"].includes(provider) || !["dev", "held-out"].includes(set)) {
  throw new Error("Use --system rules|query|prompt, --provider cloudflare|gemini and --set dev|held-out");
}
const file = (path: string) => new URL(path, import.meta.url);
const load = (path: string) => JSON.parse(readFileSync(file(path), "utf8"));

const data = new Dataset(load("../public/data/refugees.json"));
const names = new CountryNames(data);
const questions: Question[] = load(`./questions/${set}.json`);
if (!questions.length) throw new Error(`eval/questions/${set}.json is empty. See eval/README.md for how to write the questions.`);
if (system !== "rules" && missingKeys(provider).length) throw new Error(`Set ${missingKeys(provider).join(" and ")} first.`);

async function answer(q: Question): Promise<{ outcome: Outcome; result?: Interpretation }> {
  try {
    if (system === "prompt") return { outcome: baselineOutcome(await askModel(provider, baselinePrompt(data), q.question, BASELINE_SCHEMA), names) };
    const raw = system === "rules"
      ? rulesQuery(q.question, names, data.to)
      : ((await askModel(provider, buildPrompt(data.from, data.to), q.question, RAW_QUERY_SCHEMA)) as RawQuery);
    const result = interpret(raw, q.question, data, names);
    return { outcome: outcomeOf(result, data), result };
  } catch (error) {
    return { outcome: { kind: "error", message: (error as Error).message } };
  }
}

const describe = (o: Outcome) => (o.kind === "answer" ? [o.country && data.name(o.country), Number.isFinite(o.value) ? Math.round(o.value * 10) / 10 : null].filter((x) => x !== null).join(", ") : o.kind === "clarify" ? "asked which country" : o.kind === "refuse" ? "said it can't answer" : "failed to reply");
const wanted = (q: Question) => describe(q.expect.query ? outcomeOf({ kind: "query", query: fullQuery(q.expect.query, data, q.question) }, data) : { kind: q.expect.clarify ? "clarify" : "refuse" });

const answers = new Array(questions.length);
let next = 0;
await Promise.all(Array.from({ length: system === "rules" ? 1 : 4 }, async () => {
  while (next < questions.length) {
    const i = next++, q = questions[i];
    const { outcome, result } = await answer(q);
    answers[i] = { id: q.id, kind: q.kind, question: q.question, right: isRight(q, outcome, data), ...(result && { exact: sameQuery(q, result, data) }), got: describe(outcome), want: wanted(q) };
  }
}));
const failed = answers.filter((a) => a.got === "failed to reply").length;
if (failed > questions.length * 0.1) throw new Error(`${failed} of ${questions.length} calls failed, so this run isn't a fair score. Nothing was saved.`);

const right = answers.filter((a) => a.right).length;
writeFileSync(file(`./results/${set}.${system}.json`), JSON.stringify({
  set, system, model: system === "rules" ? null : providerModel(provider), date: new Date().toISOString().slice(0, 10), right, total: answers.length,
  ...(system !== "prompt" && { exact: answers.filter((a) => a.exact).length }), answers,
}, null, 1) + "\n");

const runs = readdirSync(file("./results/")).filter((f) => f.endsWith(".json")).sort().map((f) => load(`./results/${f}`));
writeFileSync(file("../public/data/scorecard.json"), JSON.stringify({
  questions: { dev: load("./questions/dev.json").length, heldOut: existsSync(file("./questions/held-out.json")) ? load("./questions/held-out.json").length : 0 }, runs,
}) + "\n");

console.log(`${system} on ${set}: ${right} of ${answers.length} right`);
for (const a of answers.filter((x) => !x.right)) console.log(`  ${a.id} ${a.question}\n      got ${a.got}, wanted ${a.want}`);
const loose = answers.filter((a) => a.right && a.exact === false);
if (loose.length) console.log(`Right headline, wrong query:\n  ${loose.map((a) => `${a.id} ${a.question}`).join("\n  ")}`);
