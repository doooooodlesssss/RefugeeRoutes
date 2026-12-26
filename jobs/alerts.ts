// Cloudflare runs this every minute. With nothing to do it reads a couple of rows and stops.
import { runAlerts } from "../server/alerts.ts";
import type { Database } from "../server/stored.ts";

export default {
  async scheduled(_event: unknown, env: { DB: Database }): Promise<void> {
    const done = await runAlerts(env.DB);
    if (done.checked || done.finished) console.log("Alerts", done);
  },
};
