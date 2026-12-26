// Talks to the signed-in part of the site, and asks for the passkey again when a change needs it.
import { startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import { useCallback, useEffect, useState } from "react";

export class DeskError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response, read: T & { error?: string; message?: string };
  try {
    res = await fetch(`./api/desk/${path}`, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    read = await res.json();
  } catch { throw new DeskError("offline", "The site didn’t answer. Check your connection and try again."); }
  if (!res.ok) throw new DeskError(read.error ?? "unknown", read.message ?? "Something didn’t work. Try again.");
  return read;
}

const HINT = "signed-in";
/** A note in this browser, so visitors who never sign in cause no extra requests. */
export function rememberSignIn(yes: boolean) { try { if (yes) localStorage.setItem(HINT, "1"); else localStorage.removeItem(HINT); } catch { /* storage can be turned off */ } }

type Start = { purpose: "new"; name: string } | { purpose: "recover"; code: string } | { purpose: "signin" | "add" | "confirm" };
/** Makes or uses a passkey. A new account or a recovery gives back a new recovery code. */
export async function passkey(start: Start): Promise<string | null> {
  const { creating, options } = await (start.purpose === "add" ? call : send)<{ creating: boolean; options: never }>("POST", "passkey/begin", start);
  let response;
  try {
    response = await (creating ? startRegistration({ optionsJSON: options }) : startAuthentication({ optionsJSON: options }));
  } catch (error) {
    if (error instanceof WebAuthnError && error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") throw new DeskError("known", "This device already has a passkey for your account.");
    throw new DeskError("cancelled", "No passkey was used, so nothing changed. Try again when you’re ready.");
  }
  const { recoveryCode } = await send<{ recoveryCode?: string | null }>("POST", "passkey/finish", { response });
  rememberSignIn(true);
  return recoveryCode ?? null;
}

export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  try { return await send<T>(method, path, body); } catch (error) {
    if (!(error instanceof DeskError) || error.code !== "confirm") throw error;
    await passkey({ purpose: "confirm" });
    return send<T>(method, path, body);
  }
}

/** Loads one address, and loads it again when asked. */
export function useDesk<T>(path: string) {
  const [state, setState] = useState<{ data: T | null; error: DeskError | null }>({ data: null, error: null });
  const reload = useCallback(() => send<T>("GET", path).then((data) => setState({ data, error: null }), (error: DeskError) => setState({ data: null, error })), [path]);
  useEffect(() => {
    let current = true;
    send<T>("GET", path).then((data) => { if (current) setState({ data, error: null }); }, (error: DeskError) => { if (current) setState({ data: null, error }); });
    return () => { current = false; };
  }, [path]);
  return { ...state, reload };
}

/** Runs one change at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await work(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  }, []);
  return { busy, error, run };
}
