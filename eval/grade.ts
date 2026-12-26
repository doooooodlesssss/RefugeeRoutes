import { runQuery } from "../shared/answer.ts";
import type { Dataset } from "../shared/data.ts";
import { alsoCounted, type Interpretation, type Query, type Reason } from "../shared/query.ts";

export type Question = {
  id: string;
  kind: "lookup" | "ranking" | "comparison" | "trend" | "ambiguous" | "trick";
  question: string;
  expect: { query?: Partial<Query>; clarify?: string[]; refuse?: Reason[] };
};
/** What any system boils down to: a country and a figure, a question back, or a no. */
export type Outcome = { kind: "answer"; country: string | null; value: number } | { kind: "clarify" } | { kind: "refuse" } | { kind: "error"; message: string };

export const fullQuery = (partial: Partial<Query>, data: Dataset, question: string): Query => {
  const query: Query = {
    intent: "total", group: "refugees", origins: [], hosts: [], by: null, measure: "count", start: null, order: "most", limit: 10,
    also: [], place: null, subject: null, ...partial, end: partial.end ?? data.to,
  };
  return { ...query, also: partial.also ?? alsoCounted(query, question, data) };
};

/** The headline of an answer: the top row of a list, or the last point of a trend. */
function headline(query: Query, data: Dataset): Outcome {
  const { rows, focus } = runQuery(query, data);
  const row = query.intent === "trend" ? rows.at(-1) : rows[focus];
  if (!row) return { kind: "answer", country: null, value: 0 };
  return { kind: "answer", country: query.by ? row.iso : null, value: row.value };
}

export function outcomeOf(result: Interpretation, data: Dataset): Outcome {
  return result.kind === "query" ? headline(result.query, data) : { kind: result.kind };
}

/** Same yardstick for every system. Lists need the right top country, everything else the right figure within 1%. */
export function isRight(question: Question, got: Outcome, data: Dataset): boolean {
  const { query, clarify } = question.expect;
  if (clarify) return got.kind === "clarify";
  if (!query) return got.kind === "refuse";
  if (got.kind !== "answer") return false;
  const want = headline(fullQuery(query, data, question.question), data);
  if (want.kind !== "answer") return false;
  if (want.country) return got.country === want.country;
  return Math.abs(got.value - want.value) <= Math.abs(want.value) * 0.01;
}

/** Stricter, only for systems that write a query: every part has to match, not just the headline. */
export function sameQuery(question: Question, got: Interpretation, data: Dataset): boolean {
  const { query, clarify, refuse } = question.expect;
  if (clarify) return got.kind === "clarify" && [...got.options].sort().join() === [...clarify].sort().join();
  if (refuse) return got.kind === "refuse" && refuse.includes(got.reason);
  if (got.kind !== "query") return false;
  const want = fullQuery(query!, data, question.question);
  const key = (q: Query) => JSON.stringify([q.intent, q.group, [...q.origins].sort(), [...q.hosts].sort(), q.by, q.measure, q.start, q.end, q.also, q.place, q.subject]);
  return key(got.query) === key(want);
}
