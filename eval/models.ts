// Calls a hosted model. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, or GEMINI_API_KEY.
import { DEFAULT_MODEL, readJson } from "../shared/prompt.ts";

export type Provider = "cloudflare" | "gemini";
export const providerModel = (provider: Provider) =>
  process.env.EVAL_MODEL ?? (provider === "cloudflare" ? DEFAULT_MODEL : "gemini-flash-lite-latest");

export function missingKeys(provider: Provider): string[] {
  const needed = provider === "cloudflare" ? ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"] : ["GEMINI_API_KEY"];
  return needed.filter((name) => !process.env[name]);
}

export async function askModel(provider: Provider, system: string, question: string, schema: object, attempt = 1): Promise<unknown> {
  const model = providerModel(provider);
  const [url, headers, body] = provider === "cloudflare"
    ? [
        `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`,
        { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
        { messages: [{ role: "system", content: system }, { role: "user", content: question }], response_format: { type: "json_schema", json_schema: schema }, max_tokens: 250, temperature: 0 },
      ]
    : [
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { "x-goog-api-key": process.env.GEMINI_API_KEY! },
        { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: question }] }], generationConfig: { temperature: 0, responseMimeType: "application/json" } },
      ];
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((done) => setTimeout(done, 4000 * attempt));
    return askModel(provider, system, question, schema, attempt + 1);
  }
  if (!res.ok) throw new Error(`${provider} answered ${res.status}`);
  const json = await res.json();
  return readJson(provider === "cloudflare" ? json.result?.response : json.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join(""));
}
