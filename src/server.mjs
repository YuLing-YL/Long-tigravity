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
import { createQuotaProvider, formatQuotaSummaryText } from "./quota-provider.mjs";

export const APP_URI = "ui://long-tigravity/app.html";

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

  return {
    hudBin: resolveHudBinPath(env.QUOTA_HUD_BIN, baseDir, platform),
    hudHtml: env.QUOTA_HUD_HTML
      ? pathApi.resolve(env.QUOTA_HUD_HTML)
      : pathApi.resolve(baseDir, "hud.html"),
    fetcher: process.argv[1]
      ? pathApi.resolve(process.argv[1])
      : pathApi.resolve(baseDir, "server.cjs"),
    pidFile,
    activityFile,
    stateFile,
    historyFile,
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

async function writeAtomicAsync(targetPath, content) {
  const tmp = `${targetPath}.${process.pid}.tmp`;
  await fs.writeFile(tmp, content, { mode: 0o600 });
  try {
    await fs.rename(tmp, targetPath);
  } catch {
    await fs.writeFile(targetPath, content, { mode: 0o600 });
    try {
      await fs.unlink(tmp);
    } catch {
      // Ignore cleanup failure
    }
  }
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

async function writeDesiredHudState(stateFile, desiredOpen) {
  try {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await writeAtomicAsync(
      stateFile,
      `${JSON.stringify({ desiredOpen: Boolean(desiredOpen), updatedAt: new Date().toISOString() })}\n`,
    );
  } catch {
    // Ignore transient disk write failures
  }
}

function readDesiredHudOpen(stateFile) {
  try {
    const raw = fsSync.readFileSync(stateFile, "utf8");
    const parsed = JSON.parse(raw);
    return parsed?.desiredOpen === true;
  } catch {
    return false;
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

async function startFloatingHud({ persistDesired = true } = {}) {
  const {
    hudBin,
    hudHtml,
    fetcher,
    pidFile,
    activityFile,
    stateFile,
    refreshSec,
    workingRefreshSec,
    targetBundleId,
    targetProcessName,
  } = resolveHudPaths();

  syncLsConnectionToActivityFile(activityFile);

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
      process.platform === "win32"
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
  const child = spawn(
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
      "--target-bundle-id",
      targetBundleId,
      "--target-process-name",
      targetProcessName,
    ],
    {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: process.env,
    },
  );
  child.unref();

  await new Promise((resolve) => setTimeout(resolve, 250));
  if (child.exitCode !== null) {
    return {
      running: false,
      alreadyRunning: false,
      pid: null,
      mode: "active-app",
      refreshSec,
      workingRefreshSec,
      htmlPath: hudHtml,
      error: `悬浮窗启动后立即退出（exitCode=${child.exitCode}）。`,
    };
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
}

async function stopFloatingHud() {
  const { hudHtml, pidFile, stateFile, refreshSec, workingRefreshSec } = resolveHudPaths();
  await writeDesiredHudState(stateFile, false);
  const status = await isHudRunning(pidFile);
  if (status.running && status.pid) {
    let killed = false;
    try {
      process.kill(status.pid, process.platform === "win32" ? undefined : "SIGTERM");
      killed = true;
    } catch {
      killed = false;
    }
    if (!killed && process.platform === "win32") {
      try {
        await execFileAsync("taskkill", ["/PID", String(status.pid), "/T", "/F"], {
          timeout: 2500,
          windowsHide: true,
        });
      } catch {
        // Ignore termination failures
      }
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
  const provider = options.provider || createQuotaProvider(options.providerOptions);
  const historyStore = options.historyStore || createHistoryStore({ filePath: paths.historyFile });

  const server = new McpServer({
    name: "long-tigravity",
    version: "1.0.0",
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
    const snapshot = await provider.getQuota({ forceRefresh, preview });

    if (!preview && snapshot.status === "ok" && !snapshot.cached) {
      historyStore.recordSnapshot(snapshot);
    }

    const history = preview
      ? getDemoHistory()
      : historyStore.getTrendSummary(snapshot.quotas);

    const enrichedSnapshot = {
      ...snapshot,
      history,
    };

    return {
      content: [
        {
          type: "text",
          text: formatQuotaSummaryText(snapshot),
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
    "toggle_floating_hud",
    {
      title: "Toggle Floating HUD",
      description:
        "开启、关闭或查询 Long-tigravity 桌面悬浮小宠（仅在 Antigravity 活跃时自动悬浮，支持拖拽拎起、点击大笑/奶蛙摇与右键设置菜单；任务中每 30 秒自动刷新，任务结束立即刷新，空闲每 5 分钟刷新）。",
      inputSchema: {
        action: z
          .enum(["show", "hide", "status"])
          .optional()
          .describe("操作类型：show（启动/显示悬浮窗，默认）、hide（关闭悬浮窗）、status（查询运行状态）"),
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
    const historyStore = createHistoryStore({ filePath: paths.historyFile });
    createQuotaProvider({ cacheTtlMs: 0, minCooldownMs: 0 })
      .getQuota({ forceRefresh: true })
      .then((snapshot) => {
        if (snapshot.status === "ok") {
          historyStore.recordSnapshot(snapshot);
        }
        process.stdout.write(`${JSON.stringify(snapshot)}\n`);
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
