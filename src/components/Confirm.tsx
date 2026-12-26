import { useState } from "react";

/** A button that asks once more, in place, before something that can't be undone. */
export function Confirm({ label, question, yes, busy, onYes }: { label: string; question: string; yes: string; busy: boolean; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="link" onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="confirm" role="group" aria-label={label}>
      <span>{question}</span>
      <button type="button" className="btn" disabled={busy} onClick={onYes} autoFocus>{yes}</button>
      <button type="button" className="link" onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}
