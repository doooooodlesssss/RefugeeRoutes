import { useState } from "react";
import { passkey, useAction } from "../desk.ts";

/** Signs in or makes an account. The recovery code is shown once, before anything else. */
export function SignIn({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"start" | "recover">("start");
  const [name, setName] = useState(""), [code, setCode] = useState("");
  const [newCode, setNewCode] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const use = (start: Parameters<typeof passkey>[0]) => run(async () => { const made = await passkey(start); if (made) setNewCode(made); else onDone(); });

  if (newCode) return <RecoveryCode code={newCode} onDone={onDone} />;
  if (!("PublicKeyCredential" in window)) return <p>This browser can’t use passkeys, so you can’t sign in here. An up-to-date Chrome, Safari, Edge or Firefox can. The map and answers work without an account.</p>;
  return (
    <div className="signin">
      {mode === "start" ? (
        <>
          <section>
            <h2>Sign in</h2>
            <p>Use the fingerprint, face or PIN that unlocks your device.</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => use({ purpose: "signin" })}>Sign in with a passkey</button>
            <p><button type="button" className="link" onClick={() => setMode("recover")}>Use a recovery code</button></p>
          </section>
          <form onSubmit={(e) => { e.preventDefault(); use({ purpose: "new", name }); }}>
            <h2>Make an account</h2>
            <p>There’s no email or password. The only thing this site asks about you is a name, which your team can see. It doesn’t have to be your real one.</p>
            <label className="field">Name<input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoComplete="nickname" /></label>
            <button type="submit" className="btn" disabled={busy}>Make an account</button>
          </form>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); use({ purpose: "recover", code }); }}>
          <h2>Use a recovery code</h2>
          <p>This makes a passkey on this device, signs out your other devices, and gives you a new code.</p>
          <label className="field">Recovery code<input type="text" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" spellCheck={false} /></label>
          <button type="submit" className="btn btn-primary" disabled={busy}>Continue</button>
          <p><button type="button" className="link" onClick={() => setMode("start")}>Back to sign in</button></p>
        </form>
      )}
      {error && <p role="alert" className="problem">{error}</p>}
    </div>
  );
}

export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  return (
    <section className="answer">
      <h2>Write down your recovery code</h2>
      <p>It’s the only way back in if you lose your passkey, and it’s shown once. Anyone who has it can open your account.</p>
      <p className="code">{code}</p>
      <button type="button" className="btn btn-primary" onClick={onDone}>I’ve saved it</button>
    </section>
  );
}
