import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Dataset, type RawDataset } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { useUrlState, type View } from "./state.ts";
import { MapView } from "./views/MapView.tsx";
import { CarryView } from "./views/CarryView.tsx";
import { ChangesView } from "./views/ChangesView.tsx";
import { ScorecardView } from "./views/ScorecardView.tsx";
import { AnswerView } from "./views/AnswerView.tsx";
import { DesignView } from "./views/DesignView.tsx";
import { AboutView } from "./views/AboutView.tsx";

// Most visitors never sign in, so this part only loads when it is needed.
const DeskPages = lazy(() => import("./views/DeskView.tsx"));
const AlertBar = lazy(() => import("./components/Alerts.tsx"));
const mayBeSignedIn = () => { try { return localStorage.getItem("signed-in") === "1"; } catch { return false; } };
const DESK: readonly View[] = ["desk", "report", "team", "join", "shared"];

const PAGES: [View, string][] = [["map", "Map"], ["carry", "Who carries the most"], ["changes", "Changes"], ["scorecard", "Scorecard"], ["desk", "Reports"], ["about", "About"]];

export function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch("./data/refugees.json", { signal: stop.signal })
      .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.json(); })
      .then((raw: RawDataset) => setData(new Dataset(raw)))
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [attempt]);

  if (data) return <Loaded data={data} />;
  return (
    <main className="container waiting">
      {failed ? (
        <div role="alert">
          <h1>The data didn’t load</h1>
          <p>Check your connection, then try again.</p>
          <button type="button" className="btn" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try again</button>
        </div>
      ) : <p role="status">Loading 26 years of data</p>}
    </main>
  );
}

function Loaded({ data }: { data: Dataset }) {
  const names = useMemo(() => new CountryNames(data), [data]);
  const [state, change] = useUrlState(data);
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <div className="container top-row">
          <a className="wordmark" href="./">RefugeeRoutes</a>
          <nav aria-label="Pages">
            {PAGES.map(([view, label]) => (
              <a key={view} href={view === "map" ? "./" : `?view=${view}`} aria-current={state.view === view ? "page" : undefined}
                onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); change({ view }); scrollTo(0, 0); }}>{label}</a>
            ))}
          </nav>
        </div>
      </header>
      {mayBeSignedIn() && <Suspense><AlertBar view={state.view} /></Suspense>}
      <main id="main" className="container" tabIndex={-1}>
        {state.view === "map" && <MapView data={data} names={names} state={state} change={change} />}
        {state.view === "carry" && <CarryView data={data} state={state} change={change} />}
        {state.view === "changes" && <ChangesView data={data} />}
        {state.view === "scorecard" && <ScorecardView />}
        {state.view === "answer" && <AnswerView id={state.answer} data={data} change={change} />}
        {DESK.includes(state.view) && <Suspense fallback={<p role="status">Loading</p>}><DeskPages state={state} data={data} change={change} /></Suspense>}
        {state.view === "design" && <DesignView />}
        {state.view === "about" && <AboutView data={data} />}
      </main>
      <footer className="container foot">
        <p>Figures: <a href="https://www.unhcr.org/refugee-statistics/">UNHCR Refugee Data Finder</a>, including UNRWA's counts. Population and income: <a href="https://data.worldbank.org/">World Bank</a>. Map shapes: Natural Earth. Borders and names don’t imply any opinion on the status of a territory. This project isn’t affiliated with UNHCR.</p>
        <p><a href="?view=design">How it’s built</a>. <a href="https://github.com/doooooodlesssss/RefugeeRoutes">Code on GitHub</a></p>
      </footer>
    </>
  );
}
