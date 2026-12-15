import os from "node:os";
import path from "node:path";
import { createHistoryStore } from "./history-store.mjs";
import { createQuotaProvider } from "./quota-provider.mjs";

function resolveHistoryFile(env = process.env) {
  if (env.QUOTA_HISTORY_FILE) {
    return path.resolve(env.QUOTA_HISTORY_FILE);
  }
  const pluginDataDir = env.PLUGIN_DATA
    ? path.resolve(env.PLUGIN_DATA)
    : path.resolve(env.USERPROFILE || env.HOME || os.homedir(), ".gemini", "antigravity", "plugin_data", "long-tigravity");
  return path.resolve(pluginDataDir, "history.json");
}

async function runFetch() {
  const historyStore = createHistoryStore({ filePath: resolveHistoryFile() });
  const snapshot = await createQuotaProvider({ cacheTtlMs: 0, minCooldownMs: 0 }).getQuota({
    forceRefresh: true,
  });
  if (snapshot.status === "ok") {
    historyStore.recordSnapshot(snapshot);
  }
  process.stdout.write(`${JSON.stringify(snapshot)}\n`);
}

runFetch()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error("[long-tigravity] Fetch failed:", err);
    process.exit(1);
  });
