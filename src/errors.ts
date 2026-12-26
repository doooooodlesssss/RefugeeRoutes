// Tells the site when its own code breaks. Sends the kind of error and where in the code, never the message or what someone typed.
let left = 5;
const seen = new Set<string>();

export function report(error: unknown) {
  if (!import.meta.env.PROD || !(error instanceof Error) || left <= 0) return;
  // The first line of the stack that is this site's own code. Browser extensions don't count.
  const [, file, line, column] = new RegExp(`${location.origin}/assets/([\\w-]+\\.js):(\\d+):(\\d+)`).exec(error.stack ?? "") ?? [];
  const where = `${file}:${line}:${column}`;
  if (!file || seen.has(where)) return;
  seen.add(where); left--;
  const view = new URLSearchParams(location.search).get("view") ?? "map";
  fetch("./api/errors", { method: "POST", headers: { "content-type": "application/json" }, keepalive: true, body: JSON.stringify({ name: error.name, file, line: Number(line), column: Number(column), view }) }).catch(() => undefined);
}
export function watchForErrors() {
  addEventListener("error", (e) => report(e.error));
  addEventListener("unhandledrejection", (e) => report(e.reason));
}
