// Cloudflare runs this every minute. It sends alerts, then clears out finished counts.
import { runAlerts } from "../server/alerts.ts";
import { jobFinished, recordError } from "../server/errors.ts";
import { tidyLimits } from "../server/limits.ts";
import type { Database } from "../server/stored.ts";

export default {
  async scheduled(_event: unknown, env: { DB: Database }): Promise<void> {
    const now = new Date();
    try {
      const done = await runAlerts(env.DB, now);
      if (done.checked || done.finished) console.log("Alerts", done);
      await tidyLimits(env.DB, now);
      // Only written when everything above worked, so a job that keeps failing looks late.
      await jobFinished(env.DB, now);
    } catch (error) {
      await recordError(env.DB, "alerts job", error, now);
      throw error;
    }
  },
};
