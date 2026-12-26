// A passkey made of plain code, for tests. It signs exactly what a real device signs.
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";

type Bytes = Uint8Array<ArrayBuffer>;
const bytes = (...parts: (number[] | Uint8Array)[]): Bytes => Uint8Array.from(parts.flatMap((p) => [...p]));
const text = (value: string) => new TextEncoder().encode(value);
const b64 = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (value: string): Bytes => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sha256 = async (value: Bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", value));
const cborBytes = (value: Uint8Array) => bytes(value.length < 256 ? [0x58, value.length] : [0x59, value.length >> 8, value.length & 255], value);
const cborText = (value: string) => bytes([0x60 + value.length], text(value));

/** Web Crypto gives r and s side by side. Passkeys send them as DER. */
function der(raw: Uint8Array): Bytes {
  const part = (n: Uint8Array) => { let i = 0; while (i < 31 && !n[i]) i++; const v = n.slice(i); const p = v[0] > 127 ? bytes([0], v) : bytes(v); return bytes([2, p.length], p); };
  const body = bytes(part(raw.slice(0, 32)), part(raw.slice(32)));
  return bytes([0x30, body.length], body);
}

export class Authenticator {
  private keys = new Map<string, { pair: CryptoKeyPair; user: string; counter: number }>();
  private readonly origin: string;
  private readonly verifiesUser: boolean;
  constructor(origin: string, verifiesUser = true) { this.origin = origin; this.verifiesUser = verifiesUser; }

  private client(type: string, challenge: string, origin = this.origin) { return bytes(text(JSON.stringify({ type, challenge, origin, crossOrigin: false }))); }
  private flags(extra = 0) { return 1 | (this.verifiesUser ? 4 : 0) | extra; }

  async create(options: PublicKeyCredentialCreationOptionsJSON, origin?: string): Promise<RegistrationResponseJSON> {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey), raw = crypto.getRandomValues(new Uint8Array(16)), id = b64(raw);
    const key = bytes([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21], cborBytes(unb64(jwk.x!)), [0x22], cborBytes(unb64(jwk.y!)));
    const data = bytes(await sha256(bytes(text(options.rp.id!))), [this.flags(0x40)], [0, 0, 0, 0], new Uint8Array(16), [0, raw.length], raw, key);
    this.keys.set(id, { pair, user: options.user.id, counter: 0 });
    return {
      id, rawId: id, type: "public-key", clientExtensionResults: {}, authenticatorAttachment: "platform",
      response: {
        clientDataJSON: b64(this.client("webauthn.create", options.challenge, origin)), transports: ["internal"],
        attestationObject: b64(bytes([0xa3], cborText("fmt"), cborText("none"), cborText("attStmt"), [0xa0], cborText("authData"), cborBytes(data))),
      },
    };
  }

  async get(options: PublicKeyCredentialRequestOptionsJSON, origin?: string): Promise<AuthenticationResponseJSON> {
    const allowed = options.allowCredentials?.map((c) => c.id) ?? [];
    const id = [...this.keys.keys()].find((k) => !allowed.length || allowed.includes(k));
    if (!id) throw new Error("This device has no passkey for that account");
    const key = this.keys.get(id)!, client = this.client("webauthn.get", options.challenge, origin);
    key.counter++;
    const data = bytes(await sha256(bytes(text(options.rpId!))), [this.flags()], [0, 0, 0, key.counter]);
    const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.pair.privateKey, bytes(data, await sha256(client))));
    return {
      id, rawId: id, type: "public-key", clientExtensionResults: {}, authenticatorAttachment: "platform",
      response: { clientDataJSON: b64(client), authenticatorData: b64(data), signature: b64(der(signature)), userHandle: key.user },
    };
  }
}
