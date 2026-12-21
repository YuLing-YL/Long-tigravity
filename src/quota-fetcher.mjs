import os from "node:os";
import path from "node:path";
import { createHistoryStore } from "./history-store.mjs";
import { readHudStateSync, resolveEffectiveLocale } from "./hud-state.mjs";
import { createQuotaProvider } from "./quota-provider.mjs";

function resolveDataDir(env = process.env) {
  return env.PLUGIN_DATA
    ? path.resolve(env.PLUGIN_DATA)
    : path.resolve(
        env.USERPROFILE || env.HOME || os.homedir(),
        ".gemini",
        "antigravity",
        "plugin_data",
        "long-tigravity",
      );
}

function resolveFetcherPaths(env = process.env) {
  const dataDir = resolveDataDir(env);
  return {
    historyFile: env.QUOTA_HISTORY_FILE ? path.resolve(env.QUOTA_HISTORY_FILE) : path.resolve(dataDir, "history.json"),
    activityFile:
      env.QUOTA_HUD_ACTIVITY_FILE || env.LONG_TIGRAVITY_ACTIVITY_FILE
        ? path.resolve(env.QUOTA_HUD_ACTIVITY_FILE || env.LONG_TIGRAVITY_ACTIVITY_FILE)
        : path.resolve(dataDir, "activity.json"),
    stateFile: env.QUOTA_HUD_STATE_FILE ? path.resolve(env.QUOTA_HUD_STATE_FILE) : path.resolve(dataDir, "hud-state.json"),
    snapshotCacheFile: env.QUOTA_SNAPSHOT_CACHE_FILE
      ? path.resolve(env.QUOTA_SNAPSHOT_CACHE_FILE)
      : path.resolve(dataDir, "last-snapshot.json"),
  };
}

async function runFetch() {
  const paths = resolveFetcherPaths();
  const force = process.argv.includes("--force");
  const hudState = readHudStateSync(paths.stateFile);
  const locale = resolveEffectiveLocale(hudState.locale);

  const historyStore = createHistoryStore({
    filePath: paths.historyFile,
    activityFilePath: paths.activityFile,
  });

  const provider = createQuotaProvider({
    snapshotCacheFile: paths.snapshotCacheFile,
    getLowThreshold: () => readHudStateSync(paths.stateFile).lowThreshold,
  });

  const snapshot = await provider.getQuota({ forceRefresh: force });
  if (snapshot.status === "ok" && !snapshot.cached) {
    historyStore.recordSnapshot(snapshot);
  }
  const history = historyStore.getTrendSummary(snapshot.quotas, { locale });
  process.stdout.write(`${JSON.stringify({ ...snapshot, history })}\n`);
}

runFetch()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error("[long-tigravity] Fetch failed:", err);
    process.exit(1);
  });
