import { execFile, spawn } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { createHistoryStore, getDemoHistory } from "./history-store.mjs";
import {
  mergeHudStateAsync,
  readHudStateSync,
  resolveEffectiveLocale,
} from "./hud-state.mjs";
import {
  buildQuotaRecommendation,
  createQuotaProvider,
  formatQuotaSummaryText,
  formatRelativeResetText,
} from "./quota-provider.mjs";

export const APP_URI = "ui://long-tigravity/app.html";
const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "1.3.2";

const execFileAsync = promisify(execFile);

function getBaseDir() {
  return path.resolve(typeof __dirname === "string" ? __dirname : path.dirname(process.argv[1] || "."));
}

function getPluginDataDir(env = process.env, platform = process.platform) {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  if (env.PLUGIN_DATA) {
    return pathApi.resolve(env.PLUGIN_DATA);
  }
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();
  return pathApi.resolve(homeDir, ".gemini", "antigravity", "plugin_data", "long-tigravity");
}

function resolveHudBinPath(rawEnvBin, baseDir, platform = process.platform) {
  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  if (!rawEnvBin) {
    return pathApi.resolve(baseDir, isWin ? "quota-hud.exe" : "quota-hud");
  }
  const resolved = pathApi.resolve(rawEnvBin);
  if (!isWin || resolved.toLowerCase().endsWith(".exe")) {
    return resolved;
  }
  const withExe = `${resolved}.exe`;
  if (fsSync.existsSync(withExe) || !fsSync.existsSync(resolved)) {
    return withExe;
  }
  return resolved;
}

export function resolveHudPaths(env = process.env, platform = process.platform) {
  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  const baseDir = getBaseDir();
  const pluginDataDir = getPluginDataDir(env, platform);
  const pidFile = env.QUOTA_HUD_PID_FILE
    ? pathApi.resolve(env.QUOTA_HUD_PID_FILE)
    : pathApi.resolve(pluginDataDir, "hud.pid");
  const activityFile =
    env.QUOTA_HUD_ACTIVITY_FILE || env.LONG_TIGRAVITY_ACTIVITY_FILE
      ? pathApi.resolve(env.QUOTA_HUD_ACTIVITY_FILE || env.LONG_TIGRAVITY_ACTIVITY_FILE)
      : pathApi.resolve(pluginDataDir, "activity.json");
  const stateFile = env.QUOTA_HUD_STATE_FILE
    ? pathApi.resolve(env.QUOTA_HUD_STATE_FILE)
    : pathApi.resolve(pluginDataDir, "hud-state.json");
  const historyFile = env.QUOTA_HISTORY_FILE
    ? pathApi.resolve(env.QUOTA_HISTORY_FILE)
    : pathApi.resolve(pluginDataDir, "history.json");
  const snapshotCacheFile = env.QUOTA_SNAPSHOT_CACHE_FILE
    ? pathApi.resolve(env.QUOTA_SNAPSHOT_CACHE_FILE)
    : pathApi.resolve(pluginDataDir, "last-snapshot.json");

  return {
    hudBin: resolveHudBinPath(env.QUOTA_HUD_BIN, baseDir, platform),
    hudHtml: env.QUOTA_HUD_HTML
      ? pathApi.resolve(env.QUOTA_HUD_HTML)
      : pathApi.resolve(baseDir, "hud.html"),
    fetcher: env.QUOTA_FETCHER_BIN
      ? pathApi.resolve(env.QUOTA_FETCHER_BIN)
      : fsSync.existsSync(path.resolve(baseDir, "quota-fetcher.cjs"))
        ? pathApi.resolve(baseDir, "quota-fetcher.cjs")
        : process.argv[1]
          ? pathApi.resolve(process.argv[1])
          : pathApi.resolve(baseDir, "server.cjs"),
    pidFile,
    activityFile,
    stateFile,
    historyFile,
    snapshotCacheFile,
    refreshSec:
      Number.isFinite(Number(env.QUOTA_HUD_REFRESH_SEC)) &&
      Number(env.QUOTA_HUD_REFRESH_SEC) >= 30
        ? Math.floor(Number(env.QUOTA_HUD_REFRESH_SEC))
        : 300,
    workingRefreshSec:
      Number.isFinite(Number(env.QUOTA_HUD_WORKING_REFRESH_SEC)) &&
      Number(env.QUOTA_HUD_WORKING_REFRESH_SEC) >= 10
        ? Math.floor(Number(env.QUOTA_HUD_WORKING_REFRESH_SEC))
        : 30,
    bgRefreshSec:
      Number.isFinite(Number(env.QUOTA_HUD_BG_REFRESH_SEC)) &&
      Number(env.QUOTA_HUD_BG_REFRESH_SEC) >= 60
        ? Math.floor(Number(env.QUOTA_HUD_BG_REFRESH_SEC))
        : 900,
    targetBundleId: env.QUOTA_HUD_TARGET_BUNDLE_ID || "com.google.antigravity",
    targetProcessName: env.QUOTA_HUD_TARGET_PROCESS_NAME || "Antigravity",
  };
}

function writeAtomicSync(targetPath, content) {
  const tmp = `${targetPath}.${process.pid}.tmp`;
  fsSync.writeFileSync(tmp, content, { mode: 0o600 });
  try {
    fsSync.renameSync(tmp, targetPath);
  } catch {
    fsSync.writeFileSync(targetPath, content, { mode: 0o600 });
    try {
      fsSync.unlinkSync(tmp);
    } catch {
      // Ignore cleanup failure
    }
  }
}

async function writeDesiredHudState(stateFile, desiredOpen) {
  await mergeHudStateAsync(stateFile, { desiredOpen: Boolean(desiredOpen) });
}

function readDesiredHudOpen(stateFile) {
  return readHudStateSync(stateFile).desiredOpen === true;
}

function syncLsConnectionToActivityFile(activityFile) {
  const lsAddress = (process.env.ANTIGRAVITY_LS_ADDRESS || "").trim();
  const csrfToken = (process.env.ANTIGRAVITY_CSRF_TOKEN || "").trim();
  if (!lsAddress || !csrfToken || !activityFile) return;

  try {
    fsSync.mkdirSync(path.dirname(activityFile), { recursive: true });
    let prev = {};
    try {
      const parsed = JSON.parse(fsSync.readFileSync(activityFile, "utf8"));
      if (parsed && typeof parsed === "object") prev = parsed;
    } catch {
      prev = {};
    }
    const nowIso = new Date().toISOString();
    const next = {
      ...prev,
      active: prev.active && typeof prev.active === "object" ? prev.active : {},
      lsAddress,
      csrfToken,
      lsUpdatedAt: nowIso,
      updatedAt: nowIso,
    };
    writeAtomicSync(activityFile, `${JSON.stringify(next)}\n`);
  } catch {
    // Best-effort connection sync
  }
}

async function isHudRunning(pidFile) {
  try {
    const rawPid = fsSync.readFileSync(pidFile, "utf8").trim();
    const pid = Number.parseInt(rawPid, 10);
    if (!Number.isFinite(pid) || pid <= 0) return { running: false, pid: null };

    if (process.platform === "win32") {
      const { stdout } = await execFileAsync(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { timeout: 2500, windowsHide: true },
      );
      if (String(stdout || "").toLowerCase().includes("quota-hud.exe")) {
        return { running: true, pid };
      }
      return { running: false, pid: null };
    }

    const { stdout } = await execFileAsync("ps", ["-p", String(pid), "-o", "comm="], {
      timeout: 2000,
    });
    const comm = String(stdout || "").trim();
    if (comm.includes("quota-hud")) {
      return { running: true, pid };
    }
    return { running: false, pid: null };
  } catch {
    return { running: false, pid: null };
  }
}

const HUD_CHILD_ENV_EXACT = new Set([
  "PATH",
  "Path",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SystemRoot",
  "WINDIR",
  "COMSPEC",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
]);

const HUD_CHILD_ENV_PREFIXES = ["ANTIGRAVITY_", "QUOTA_", "LONG_TIGRAVITY_"];
const HUD_CHILD_ENV_EXTRA = new Set(["AGY_BIN", "PLUGIN_DATA", "PLUGIN_ROOT"]);

/**
 * Filter child process environment variables to an explicit allowlist so unrelated host secrets do not leak into the HUD.
 */
export function buildHudChildEnv(env = process.env) {
  const filtered = {};
  for (const [key, value] of Object.entries(env || {})) {
    if (value === undefined) continue;
    if (
      HUD_CHILD_ENV_EXACT.has(key) ||
      HUD_CHILD_ENV_EXTRA.has(key) ||
      HUD_CHILD_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      filtered[key] = value;
    }
  }
  return filtered;
}

const pendingHudStarts = new Map();

async function withStartLock(lockPath, fn) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + 2500;
  let handle = null;
  while (Date.now() <= deadline) {
    try {
      handle = await fs.open(lockPath, "wx");
      break;
    } catch (err) {
      if (err?.code === "EEXIST") {
        try {
          const st = await fs.stat(lockPath);
          if (Date.now() - st.mtimeMs > 10_000) {
            await fs.unlink(lockPath);
            continue;
          }
        } catch {
          // Lock vanished; retry
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
      } else {
        break;
      }
    }
  }

  try {
    return await fn();
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // Ignore close failure
      }
      try {
        await fs.unlink(lockPath);
      } catch {
        // Ignore unlink failure
      }
    }
  }
}

export async function startFloatingHud({
  persistDesired = true,
  env = process.env,
  platform = process.platform,
} = {}) {
  const paths = resolveHudPaths(env, platform);
  const lockKey = paths.pidFile;
  if (pendingHudStarts.has(lockKey)) {
    return pendingHudStarts.get(lockKey);
  }

  const startPromise = (async () => {
    const {
      hudBin,
      hudHtml,
      fetcher,
      pidFile,
      activityFile,
      stateFile,
      refreshSec,
      workingRefreshSec,
      bgRefreshSec,
      targetBundleId,
      targetProcessName,
    } = paths;

    syncLsConnectionToActivityFile(activityFile);

    return withStartLock(`${pidFile}.start.lock`, async () => {
      const status = await isHudRunning(pidFile);
      if (status.running) {
        if (persistDesired) await writeDesiredHudState(stateFile, true);
        return {
          running: true,
          alreadyRunning: true,
          pid: status.pid,
          mode: "active-app",
          refreshSec,
          workingRefreshSec,
          htmlPath: hudHtml,
          error: null,
        };
      }

      if (!fsSync.existsSync(hudBin)) {
        const missingHint =
          platform === "win32"
            ? `未找到 Windows 悬浮窗可执行文件: ${hudBin}。请运行 install.ps1 下载预编译 quota-hud.exe，或安装 .NET 8 SDK 后运行 npm run build。`
            : `未找到悬浮窗可执行文件: ${hudBin}，请先运行 npm run build。`;
        return {
          running: false,
          alreadyRunning: false,
          pid: null,
          mode: "active-app",
          refreshSec,
          workingRefreshSec,
          htmlPath: hudHtml,
          error: missingHint,
        };
      }

      if (persistDesired) await writeDesiredHudState(stateFile, true);
      await fs.mkdir(path.dirname(pidFile), { recursive: true });

      let spawnError = null;
      let exitedCode = null;
      let child;
      try {
        child = spawn(
          hudBin,
          [
            "--html",
            hudHtml,
            "--fetcher",
            fetcher,
            "--node",
            path.resolve(process.execPath),
            "--pid-file",
            pidFile,
            "--activity-file",
            activityFile,
            "--state-file",
            stateFile,
            "--refresh-sec",
            String(refreshSec),
            "--working-refresh-sec",
            String(workingRefreshSec),
            "--bg-refresh-sec",
            String(bgRefreshSec),
            "--target-bundle-id",
            targetBundleId,
            "--target-process-name",
            targetProcessName,
          ],
          {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
            env: buildHudChildEnv(env),
          },
        );
      } catch (err) {
        return {
          running: false,
          alreadyRunning: false,
          pid: null,
          mode: "active-app",
          refreshSec,
          workingRefreshSec,
          htmlPath: hudHtml,
          error: `启动悬浮窗失败: ${err?.message || String(err)}`,
        };
      }

      child.on("error", (err) => {
        spawnError = err;
      });
      child.on("exit", (code) => {
        exitedCode = code;
      });
      child.unref();

      const startMs = Date.now();
      while (Date.now() - startMs < 900) {
        if (spawnError) {
          return {
            running: false,
            alreadyRunning: false,
            pid: null,
            mode: "active-app",
            refreshSec,
            workingRefreshSec,
            htmlPath: hudHtml,
            error: `悬浮窗启动失败: ${spawnError.message || String(spawnError)}`,
          };
        }
        if (exitedCode !== null || child.exitCode !== null) {
          const code = exitedCode ?? child.exitCode;
          return {
            running: false,
            alreadyRunning: false,
            pid: null,
            mode: "active-app",
            refreshSec,
            workingRefreshSec,
            htmlPath: hudHtml,
            error: `悬浮窗启动后立即退出（exitCode=${code}）。`,
          };
        }
        if (Date.now() - startMs >= 200) {
          const live = await isHudRunning(pidFile);
          if (live.running && live.pid) {
            return {
              running: true,
              alreadyRunning: false,
              pid: live.pid,
              mode: "active-app",
              refreshSec,
              workingRefreshSec,
              htmlPath: hudHtml,
              error: null,
            };
          }
        }
        if (Date.now() - startMs >= 450 && child.pid) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      return {
        running: true,
        alreadyRunning: false,
        pid: child.pid ?? null,
        mode: "active-app",
        refreshSec,
        workingRefreshSec,
        htmlPath: hudHtml,
        error: null,
      };
    });
  })();

  pendingHudStarts.set(lockKey, startPromise);
  try {
    return await startPromise;
  } finally {
    pendingHudStarts.delete(lockKey);
  }
}

export async function stopFloatingHud({ env = process.env, platform = process.platform } = {}) {
  const { hudHtml, pidFile, stateFile, refreshSec, workingRefreshSec } = resolveHudPaths(env, platform);
  await writeDesiredHudState(stateFile, false);
  const status = await isHudRunning(pidFile);
  if (status.running && status.pid) {
    let killed = false;
    try {
      process.kill(status.pid, platform === "win32" ? undefined : "SIGTERM");
      killed = true;
    } catch {
      killed = false;
    }
    if (!killed && platform === "win32") {
      try {
        await execFileAsync("taskkill", ["/PID", String(status.pid), "/T", "/F"], {
          timeout: 2500,
          windowsHide: true,
        });
      } catch {
        // Check actual process state below before unlinking pidFile
      }
    }

    let stillRunning = true;
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const check = await isHudRunning(pidFile);
      if (!check.running) {
        stillRunning = false;
        break;
      }
    }

    if (stillRunning) {
      return {
        running: true,
        alreadyRunning: true,
        pid: status.pid,
        mode: "active-app",
        refreshSec,
        workingRefreshSec,
        htmlPath: hudHtml,
        error: "无法终止旧悬浮窗进程，保留 hud.pid 以便重试。",
      };
    }
  }

  try {
    await fs.unlink(pidFile);
  } catch {
    // Ignore missing pid file
  }
  return {
    running: false,
    alreadyRunning: false,
    pid: null,
    mode: "active-app",
    refreshSec,
    workingRefreshSec,
    htmlPath: hudHtml,
    error: null,
  };
}

export async function restartFloatingHud({ env = process.env, platform = process.platform } = {}) {
  const stopResult = await stopFloatingHud({ env, platform });
  if (stopResult.error) {
    return { ...stopResult, restarted: false };
  }
  const startResult = await startFloatingHud({ persistDesired: true, env, platform });
  return {
    ...startResult,
    restarted: Boolean(startResult.running && !startResult.error),
  };
}

function resolveHtmlPath() {
  if (process.env.QUOTA_APP_HTML) {
    return path.resolve(process.env.QUOTA_APP_HTML);
  }
  return path.resolve(getBaseDir(), "app.html");
}

async function readAppHtml() {
  const htmlPath = resolveHtmlPath();
  try {
    const html = await fs.readFile(htmlPath, "utf8");
    if (html && html.trim().length > 0) {
      return html;
    }
  } catch (err) {
    console.error(`[long-tigravity] Failed to read app HTML at ${htmlPath}:`, err?.message || err);
  }
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>Long-tigravity</title></head>
<body style="font-family: system-ui, sans-serif; padding: 16px;">
  <h3>Long-tigravity UI 未加载</h3>
  <p>未找到构建后的界面文件，请先在项目目录运行 <code>npm run build</code>。</p>
</body>
</html>`;
}

export function createQuotaServer(options = {}) {
  const paths = resolveHudPaths();
  const provider =
    options.provider ||
    createQuotaProvider({
      snapshotCacheFile: paths.snapshotCacheFile,
      getLowThreshold: () => readHudStateSync(paths.stateFile).lowThreshold,
      ...(options.providerOptions || {}),
    });
  const historyStore =
    options.historyStore ||
    createHistoryStore({
      filePath: paths.historyFile,
      activityFilePath: paths.activityFile,
    });

  const server = new McpServer({
    name: "long-tigravity",
    version: APP_VERSION,
  });

  const quotaInputShape = {
    forceRefresh: z
      .boolean()
      .optional()
      .describe("是否绕过 30 秒缓存强制刷新（仍受最小冷却时间保护）"),
    preview: z
      .boolean()
      .optional()
      .describe("是否返回示例预览数据（仅用于调试和调整界面样式）"),
  };

  async function handleQuotaTool(args = {}) {
    const forceRefresh = Boolean(args?.forceRefresh);
    const preview = Boolean(args?.preview);
    const hudState = readHudStateSync(paths.stateFile);
    const locale = resolveEffectiveLocale(hudState.locale);
    const snapshot = await provider.getQuota({ forceRefresh, preview });

    if (!preview && snapshot.status === "ok" && !snapshot.cached) {
      historyStore.recordSnapshot(snapshot);
    }

    const history = preview
      ? getDemoHistory(Date.now(), locale)
      : historyStore.getTrendSummary(snapshot.quotas, { locale });

    const recommendation = buildQuotaRecommendation(
      snapshot,
      history,
      hudState.lowThreshold,
      locale,
    );

    const enrichedSnapshot = {
      ...snapshot,
      history,
      recommendation,
      preferences: {
        lowThreshold: hudState.lowThreshold,
        displayMode: hudState.displayMode,
        locale: hudState.locale,
        effectiveLocale: locale,
        petSkin: hudState.petSkin,
        gaugeSlots: hudState.gaugeSlots,
      },
    };

    return {
      content: [
        {
          type: "text",
          text: formatQuotaSummaryText(snapshot, { history, locale }),
        },
      ],
      structuredContent: enrichedSnapshot,
    };
  }

  registerAppTool(
    server,
    "open_quota_panel",
    {
      title: "Long-tigravity",
      description:
        "打开 Long-tigravity 剩余额度监控面板（侧边栏 / 左侧全局视图），展示当前各模型分组剩余百分比、重置时间、历史消耗趋势与 AI Credits。",
      inputSchema: quotaInputShape,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { resourceUri: APP_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "Long-tigravity" },
            { type: "global", title: "Long-tigravity" },
          ],
        },
      },
    },
    handleQuotaTool,
  );

  registerAppTool(
    server,
    "check_quota_inline",
    {
      title: "Check Quota (Inline)",
      description:
        "在当前对话中内联展示剩余额度卡片与纯文本摘要（适合快速查看或纯 CLI 终端使用）。",
      inputSchema: quotaInputShape,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { resourceUri: APP_URI },
      },
    },
    handleQuotaTool,
  );

  registerAppTool(
    server,
    "refresh_quota",
    {
      title: "Refresh Quota",
      description: "App 内部刷新与示例预览切换工具（仅供 UI 视图调用）。",
      inputSchema: quotaInputShape,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { visibility: ["app"] },
      },
    },
    handleQuotaTool,
  );

  server.registerTool(
    "get_quota_status",
    {
      title: "Get Quota Status (JSON)",
      description:
        "无界面轻量额度查询工具（仅供 Agent 在大任务前评估余量、消耗速率与是否建议切换模型）。",
      inputSchema: {
        forceRefresh: z
          .boolean()
          .optional()
          .describe("是否绕过 30 秒缓存强制刷新（仍受最小冷却时间保护）"),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args = {}) => {
      const hudState = readHudStateSync(paths.stateFile);
      const locale = resolveEffectiveLocale(hudState.locale);
      const snapshot = await provider.getQuota({
        forceRefresh: Boolean(args?.forceRefresh),
        preview: false,
      });

      if (snapshot.status === "ok" && !snapshot.cached) {
        historyStore.recordSnapshot(snapshot);
      }

      const history = historyStore.getTrendSummary(snapshot.quotas, { locale });
      const recommendation = buildQuotaRecommendation(
        snapshot,
        history,
        hudState.lowThreshold,
        locale,
      );
      const nowMs = Date.now();
      const trendBuckets = history?.buckets || {};
      const compactQuotas = (Array.isArray(snapshot.quotas) ? snapshot.quotas : []).map((q) => {
        const trend = q?.id ? trendBuckets[q.id] : null;
        return {
          id: q.id,
          group: q.group,
          window: q.window || q.bucketName || null,
          remainingPercent: q.remainingPercent,
          status: q.status,
          resetAt: q.resetAt || null,
          resetIn: formatRelativeResetText(q.resetAt, q.remainingPercent, locale, nowMs),
          burnRatePerHour: trend?.burnRatePerHour ?? null,
          etaMinutes: trend?.etaMinutes ?? null,
          etaText: trend?.etaText ?? null,
          willExhaustBeforeReset: trend?.willExhaustBeforeReset ?? null,
        };
      });

      const structured = {
        status: snapshot.status,
        checkedAt: snapshot.checkedAt,
        cached: Boolean(snapshot.cached),
        plan: snapshot.plan || null,
        credits: snapshot.credits || null,
        lowThreshold: hudState.lowThreshold,
        quotas: compactQuotas,
        topConversations: history?.topConversations || [],
        recommendation,
      };

      const summaryText = `${formatQuotaSummaryText(snapshot, { history, locale, nowMs })}\n- ${locale === "en" ? "Recommendation" : "建议"} [${recommendation.level}]: ${recommendation.reason} ${recommendation.suggestedAction}`;
      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: structured,
      };
    },
  );

  server.registerTool(
    "update_hud_preferences",
    {
      title: "Update HUD Preferences",
      description: "App 内部偏好同步工具（仅供 UI 视图调用，写入 hud-state.json 与悬浮窗同步）。",
      inputSchema: {
        locale: z.enum(["auto", "zh", "en"]).optional(),
        lowThreshold: z.union([z.literal(10), z.literal(15), z.literal(20)]).optional(),
        displayMode: z.enum(["pet", "both", "tray"]).optional(),
        petSkin: z.enum(["yellow", "gemini"]).optional(),
        gaugeSlots: z
          .array(
            z.object({
              bucketId: z.string(),
              label: z.string().optional(),
            }),
          )
          .length(4)
          .nullable()
          .optional(),
      },
      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { visibility: ["app"] },
      },
    },
    async (args = {}) => {
      const patch = {};
      if (args.locale !== undefined) patch.locale = args.locale;
      if (args.lowThreshold !== undefined) patch.lowThreshold = args.lowThreshold;
      if (args.displayMode !== undefined) patch.displayMode = args.displayMode;
      if (args.petSkin !== undefined) patch.petSkin = args.petSkin;
      if (args.gaugeSlots !== undefined) {
        patch.gaugeSlots =
          args.gaugeSlots === null
            ? null
            : args.gaugeSlots.map((slot) => ({
                bucketId: slot.bucketId || "auto",
                label: slot.label || "",
              }));
      }
      const next = await mergeHudStateAsync(paths.stateFile, patch);
      const effectiveLocale = resolveEffectiveLocale(next.locale);
      const preferences = {
        lowThreshold: next.lowThreshold,
        displayMode: next.displayMode,
        locale: next.locale,
        effectiveLocale,
        petSkin: next.petSkin,
        gaugeSlots: next.gaugeSlots,
      };
      return {
        content: [
          {
            type: "text",
            text: effectiveLocale === "en" ? "Preferences saved." : "偏好设置已保存并与悬浮窗同步。",
          },
        ],
        structuredContent: { ok: true, preferences },
      };
    },
  );

  server.registerTool(
    "toggle_floating_hud",
    {
      title: "Toggle Floating HUD",
      description:
        "开启、关闭或查询 Long-tigravity 桌面悬浮小宠（仅在 Antigravity 活跃时自动悬浮，支持拖拽拎起、点击大笑/奶蛙摇与右键设置菜单；任务中每 30 秒自动刷新，任务结束立即刷新，空闲每 5 分钟刷新）。",
      inputSchema: {
        action: z
          .enum(["show", "hide", "restart", "status"])
          .optional()
          .describe("操作类型：show（启动/显示悬浮窗，默认）、hide（关闭悬浮窗）、restart（一键重启悬浮窗）、status（查询运行状态）"),
      },
      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args = {}) => {
      const action = args?.action || "show";
      let result;
      if (action === "hide") {
        result = await stopFloatingHud();
      } else if (action === "restart") {
        result = await restartFloatingHud();
      } else if (action === "status") {
        const curPaths = resolveHudPaths();
        const st = await isHudRunning(curPaths.pidFile);
        result = {
          running: st.running,
          alreadyRunning: st.running,
          pid: st.pid,
          mode: "active-app",
          refreshSec: curPaths.refreshSec,
          workingRefreshSec: curPaths.workingRefreshSec,
          htmlPath: curPaths.hudHtml,
          error: null,
        };
      } else {
        result = await startFloatingHud();
      }

      const summary = result.error
        ? `悬浮窗操作失败: ${result.error}`
        : action === "restart" && result.running
          ? `Long-tigravity 悬浮窗已重启（PID: ${result.pid}，右键小宠可打开设置菜单）。`
          : result.running
            ? `Long-tigravity 悬浮窗已运行（PID: ${result.pid}，右键小宠可打开设置菜单；任务中每 ${result.workingRefreshSec} 秒刷新，结束立即刷新，空闲每 ${Math.round(result.refreshSec / 60)} 分钟刷新）。`
            : "Long-tigravity 悬浮窗已关闭。";

      return {
        content: [{ type: "text", text: summary }],
        structuredContent: result,
      };
    },
  );

  registerAppResource(
    server,
    "Long-tigravity UI",
    APP_URI,
    {
      description: "Interactive Long-tigravity Quota Monitor MCP App view",
      _meta: {
        ui: { prefersBorder: false },
      },
    },
    async () => {
      const html = await readAppHtml();
      return {
        contents: [
          {
            uri: APP_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: {
              ui: { prefersBorder: false },
            },
          },
        ],
      };
    },
  );

  return server;
}

export async function startServer() {
  const paths = resolveHudPaths();
  syncLsConnectionToActivityFile(paths.activityFile);

  const server = createQuotaServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);

  if (process.env.LONG_TIGRAVITY_NO_AUTO_START !== "1" && readDesiredHudOpen(paths.stateFile)) {
    void startFloatingHud({ persistDesired: false }).catch((err) => {
      console.error("[long-tigravity] Auto-restore HUD failed:", err?.message || err);
    });
  }
}

const isEntrypoint =
  typeof require !== "undefined" && typeof module !== "undefined"
    ? require.main === module
    : Boolean(process.argv[1] && path.basename(process.argv[1]) === "server.mjs");

if (isEntrypoint) {
  if (process.argv.includes("--fetch-quota")) {
    const paths = resolveHudPaths();
    const force = process.argv.includes("--force");
    const hudState = readHudStateSync(paths.stateFile);
    const locale = resolveEffectiveLocale(hudState.locale);
    const historyStore = createHistoryStore({
      filePath: paths.historyFile,
      activityFilePath: paths.activityFile,
    });
    createQuotaProvider({
      snapshotCacheFile: paths.snapshotCacheFile,
      getLowThreshold: () => readHudStateSync(paths.stateFile).lowThreshold,
    })
      .getQuota({ forceRefresh: force })
      .then((snapshot) => {
        if (snapshot.status === "ok" && !snapshot.cached) {
          historyStore.recordSnapshot(snapshot);
        }
        const history = historyStore.getTrendSummary(snapshot.quotas, { locale });
        process.stdout.write(`${JSON.stringify({ ...snapshot, history })}\n`);
        process.exit(0);
      })
      .catch((err) => {
        console.error("[long-tigravity] Fetch failed:", err);
        process.exit(1);
      });
  } else {
    startServer().catch((err) => {
      console.error("[long-tigravity] Fatal server error:", err);
      process.exit(1);
    });
  }
}
