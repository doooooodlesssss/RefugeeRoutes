// Everything on screen is described by the address, so any view can be shared as a link.
import { useCallback, useEffect, useState } from "react";
import { MEASURES, type Dataset, type Measure, type Role } from "../shared/data.ts";

export const VIEWS = ["map", "carry", "changes", "scorecard", "about", "design", "answer", "desk", "report", "team", "join", "shared"] as const;
export type View = (typeof VIEWS)[number];

export type State = {
  view: View;
  /** The chosen country, or null for the whole world. */
  country: string | null;
  /** Which side the circles show: where people live, or where they are from. */
  by: Role;
  group: Measure;
  year: number;
  /** Show the groups the refugee count leaves out. */
  hidden: boolean;
  question: string;
  /** A saved answer to show. */
  answer: string;
  /** The report, shared report or team to show. */
  id: string;
};
const WITH_ID: readonly View[] = ["report", "team", "shared"];

const defaults = (data: Dataset): State => ({ view: "map", country: null, by: "host", group: "refugees", year: data.to, hidden: false, question: "", answer: "", id: "" });

function read(data: Dataset): State {
  const p = new URLSearchParams(location.search);
  const base = defaults(data);
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T =>
    allowed.includes(p.get(key) as T) ? (p.get(key) as T) : fallback;
  const year = Number(p.get("year"));
  const country = p.get("country");
  return {
    view: pick("view", VIEWS, base.view),
    country: country && data.countries.has(country) ? country : null,
    by: pick("by", ["host", "origin"], base.by),
    group: pick("group", MEASURES, base.group),
    year: Number.isInteger(year) && year >= data.from && year <= data.to ? year : base.year,
    hidden: p.get("hidden") === "1",
    question: p.get("q") ?? "",
    answer: p.get("answer") ?? "",
    id: p.get("id") ?? "",
  };
}

function write(state: State, data: Dataset): string {
  const base = defaults(data);
  const p = new URLSearchParams();
  if (state.view !== base.view) p.set("view", state.view);
  if (state.country) p.set("country", state.country);
  if (state.by !== base.by) p.set("by", state.by);
  if (state.group !== base.group) p.set("group", state.group);
  if (state.year !== base.year) p.set("year", String(state.year));
  if (state.hidden) p.set("hidden", "1");
  if (state.question) p.set("q", state.question);
  if (state.view === "answer") p.set("answer", state.answer);
  if (WITH_ID.includes(state.view)) p.set("id", state.id);
  return p.size ? `?${p}` : location.pathname;
}

export type SetState = (change: Partial<State>) => void;

export function useUrlState(data: Dataset): [State, SetState] {
  const [state, setState] = useState(() => read(data));
  useEffect(() => {
    const onBack = () => setState(read(data));
    addEventListener("popstate", onBack);
    return () => removeEventListener("popstate", onBack);
  }, [data]);
  const change = useCallback<SetState>((next) => setState((old) => ({ ...old, ...next })), []);
  const { view, question } = state;
  // A new page or question gets its own step in the browser's history. Smaller changes replace it.
  useEffect(() => {
    const url = write(state, data);
    if (url === (location.search || location.pathname)) return;
    const now = read(data);
    if (now.view !== view || now.question !== question) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
  }, [state, data, view, question]);
  return [state, change];
}
