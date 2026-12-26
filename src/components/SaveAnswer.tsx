import { useState } from "react";
import type { SavedAnswer } from "../../server/answers.ts";
import type { RawQuery } from "../../shared/query.ts";
import { CopyLink } from "./CopyLink.tsx";

type State = { step: "ready" | "saving" } | { step: "saved"; id: string } | { step: "failed"; message: string };

export function SaveAnswer({ question, query, signature, version }: { question: string; query: RawQuery; signature: string | null; version: number }) {
  const [state, setState] = useState<State>({ step: "ready" });
  const save = async () => {
    setState({ step: "saving" });
    try {
      const res = await fetch("./api/answers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, query, signature, version }), signal: AbortSignal.timeout(15_000) });
      const body = (await res.json()) as SavedAnswer | { message: string };
      setState("id" in body ? { step: "saved", id: body.id } : { step: "failed", message: body.message });
    } catch {
      setState({ step: "failed", message: "The answer wasn’t saved. Check your connection and try again." });
    }
  };
  if (state.step === "saved") return <><a className="btn" href={`?view=answer&answer=${state.id}`}>Open saved answer</a><CopyLink to={`?view=answer&answer=${state.id}`} /></>;
  return (
    <>
      <button type="button" className="btn" disabled={state.step === "saving"} onClick={save}>{state.step === "saving" ? "Saving" : "Save this answer"}</button>
      {state.step === "failed" && <span role="alert">{state.message}</span>}
    </>
  );
}
