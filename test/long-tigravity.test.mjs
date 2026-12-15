import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  analyzeQuotaHistory,
  createHistoryStore,
  getDemoHistory,
} from "../src/history-store.mjs";
import {
  createQuotaProvider,
  findAgyBinary,
  formatQuotaSummaryText,
  getDemoSnapshot,
  parseQuotaPayload,
} from "../src/quota-provider.mjs";
import { resolveHudPaths } from "../src/server.mjs";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const pluginDir = path.join(rootDir, "long-tigravity");

const ALLOWED_PLUGIN_KEYS = new Set([
  "$schema",
  "name",
  "displayName",
  "display_name",
  "description",
  "version",
  "disabled",
  "logo",
  "suggestedPrompts",
  "suggested_prompts",
  "skills",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
  "extensions",
]);

test("Long-tigravity plugin manifest, safe hooks, mcp_config, and HUD assets conform cleanly", () => {
  const manifestPath = path.join(pluginDir, "plugin.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.name, "long-tigravity");
  assert.equal(manifest.displayName, "Long-tigravity");
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  for (const key of Object.keys(manifest)) {
    assert.ok(ALLOWED_PLUGIN_KEYS.has(key), `Unexpected top-level plugin.json key: ${key}`);
  }

  assert.ok(Array.isArray(manifest.suggestedPrompts));
  assert.ok(manifest.suggestedPrompts.length <= 3);

  const logoPath = path.join(pluginDir, manifest.logo);
  assert.ok(fs.existsSync(logoPath), "Logo file must exist");

  const mcpConfig = JSON.parse(fs.readFileSync(path.join(pluginDir, "mcp_config.json"), "utf8"));
  assert.ok(mcpConfig.mcpServers?.quota);
  assert.equal(mcpConfig.mcpServers.quota.command, "node");
  assert.deepEqual(mcpConfig.mcpServers.quota.args, ["${PLUGIN_ROOT}/dist/server.cjs"]);
  assert.equal(mcpConfig.mcpServers.quota.env?.QUOTA_HUD_WORKING_REFRESH_SEC, "30");
  assert.equal(mcpConfig.mcpServers.quota.env?.QUOTA_HUD_STATE_FILE, "${PLUGIN_DATA}/hud-state.json");
  assert.equal(mcpConfig.mcpServers.quota.env?.QUOTA_HISTORY_FILE, "${PLUGIN_DATA}/history.json");

  const hooksPath = path.join(pluginDir, "hooks.json");
  assert.ok(fs.existsSync(hooksPath), "Safe PreInvocation/Stop hooks.json must exist");
  const hooks = JSON.parse(fs.readFileSync(hooksPath, "utf8"));
  const activityHook = hooks["long-tigravity-activity"];
  assert.ok(activityHook, "Missing long-tigravity-activity hook entry");
  assert.equal(activityHook.PreToolUse, undefined, "PreToolUse must NEVER be present");
  assert.ok(Array.isArray(activityHook.PreInvocation) && activityHook.PreInvocation.length === 1);
  assert.ok(Array.isArray(activityHook.Stop) && activityHook.Stop.length === 1);

  const hudBinName = process.platform === "win32" ? "quota-hud.exe" : "quota-hud";
  for (const artifact of ["server.cjs", "activity-hook.cjs", "app.html", "hud.html", hudBinName]) {
    assert.ok(fs.existsSync(path.join(pluginDir, "dist", artifact)), `Missing dist/${artifact}`);
  }
  if (process.platform !== "win32") {
    fs.accessSync(path.join(pluginDir, "dist", hudBinName), fs.constants.X_OK);
  }

  // Verify macOS & Windows HUD source projects, installer, and GitHub workflows exist
  assert.ok(fs.existsSync(path.join(rootDir, "src", "hud", "mac", "QuotaHud.swift")));
  const winCsproj = fs.readFileSync(path.join(rootDir, "src", "hud", "win", "QuotaHudWin.csproj"), "utf8");
  assert.match(winCsproj, /Microsoft\.Web\.WebView2/);
  assert.match(winCsproj, /IncludeNativeLibrariesForSelfExtract/);
  const winMainXaml = fs.readFileSync(path.join(rootDir, "src", "hud", "win", "MainWindow.xaml"), "utf8");
  assert.match(winMainXaml, /WebView2CompositionControl/);
  assert.match(winMainXaml, /AllowsTransparency="True"/);
  const winPsInstaller = fs.readFileSync(path.join(rootDir, "install.ps1"), "utf8");
  assert.match(winPsInstaller, /Junction/);
  assert.ok(fs.existsSync(path.join(rootDir, ".github", "workflows", "ci.yml")));
  assert.ok(fs.existsSync(path.join(rootDir, ".github", "workflows", "release.yml")));

  const petSpriteDir = path.join(rootDir, "src", "hud", "pet");
  for (const name of [
    "idle_stand.png",
    "idle_blink.png",
    "idle_side.png",
    "idle_laugh_1.png",
    "idle_laugh_2.png",
    "idle_laugh_3.png",
    "idle_laugh_4.png",
    "idle_laugh_5.png",
    "idle_dance_1.png",
    "idle_dance_2.png",
    "idle_dance_3.png",
    "idle_dance_4.png",
    "idle_dance_5.png",
    "idle_dance_6.png",
    "idle_kungfu.png",
    "idle_zen.png",
    "idle_arms.png",
    "idle_redhead.png",
    "idle_drag.png",
    "idle_weak_1.png",
    "idle_weak_2.png",
    "idle_weak_drag.png",
    "suit_transition.png",
    "suit_stand.png",
    "suit_side.png",
    "suit_drag.png",
    "suit_weak_drag.png",
    "suit_dead.png",
    "suit_dead_dizzy.png",
    "suit_dead_fall.png",
    "suit_dead_getup.png",
    "work_type_1.png",
    "work_type_2.png",
    "work_weak_1.png",
    "work_weak_2.png",
    "work_annoyed.png",
    "work_annoyed_2.png",
    "work_redhead.png",
    "work_redhead_2.png",
  ]) {
    assert.ok(fs.existsSync(path.join(petSpriteDir, name)), `Missing pet sprite: ${name}`);
  }

  const hudHtml = fs.readFileSync(path.join(pluginDir, "dist", "hud.html"), "utf8");
  assert.match(hudHtml, /hud-gauge-svg/);
  assert.match(hudHtml, /__setPetState/);
  assert.match(hudHtml, /__setHostPointer/);
  assert.match(hudHtml, /__setHudScale/);
  assert.match(hudHtml, /__setHudPaused/);
  assert.match(hudHtml, /__setPetDragging/);
  assert.match(hudHtml, /__setPetDragVelocity/);
  assert.match(hudHtml, /__setDemoWorking/);
  assert.match(hudHtml, /__setDemoWeak/);
  assert.match(hudHtml, /__setDemoDead/);
  assert.match(hudHtml, /idle_dance_1/);
  assert.match(hudHtml, /idle_zen/);
  assert.match(hudHtml, /idle_arms/);
  assert.match(hudHtml, /idle_drag/);
  assert.match(hudHtml, /idle_weak_1/);
  assert.match(hudHtml, /idle_weak_drag/);
  assert.match(hudHtml, /work_weak_1/);
  assert.match(hudHtml, /is-weak-idle/);
  assert.match(hudHtml, /is-weak-working/);
  assert.match(hudHtml, /suit_drag/);
  assert.match(hudHtml, /suit_weak_drag/);
  assert.match(hudHtml, /suit_dead/);
  assert.match(hudHtml, /suit_dead_dizzy/);
  assert.match(hudHtml, /suit_dead_fall/);
  assert.match(hudHtml, /suit_dead_getup/);
  assert.match(hudHtml, /transitionToDead/);
  assert.match(hudHtml, /transitionFromDead/);
  assert.match(hudHtml, /hud-dead-countdown/);
  assert.match(hudHtml, /is-dead/);
  assert.match(hudHtml, /activeRunCount >= 2/);
  assert.match(hudHtml, /setInterval\(/);
  assert.match(hudHtml, /window\.chrome\?\.webview/);
  assert.doesNotMatch(hudHtml, /scheduleGlance/);
  assert.doesNotMatch(hudHtml, /hud-controls/);
  assert.doesNotMatch(hudHtml, /hud-pet-bubble/);
  assert.equal((hudHtml.match(/class="hud-gauge /g) || []).length, 4);
  assert.ok(Buffer.byteLength(hudHtml, "utf8") < 3 * 1024 * 1024);

  const skillCheck = fs.readFileSync(path.join(pluginDir, "skills", "check-quota", "SKILL.md"), "utf8");
  assert.match(skillCheck, /long-tigravity_quota/);

  const skillHud = fs.readFileSync(path.join(pluginDir, "skills", "quota-hud", "SKILL.md"), "utf8");
  assert.match(skillHud, /long-tigravity_quota/);
  assert.match(skillHud, /右键/);
});

test("activity-hook.cjs records active state on start, clears on stop, and fails open safely", async () => {
  const hookBin = path.join(pluginDir, "dist", "activity-hook.cjs");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lt-hook-test-"));
  const actFile = path.join(tempDir, "activity.json");

  function runHook(mode, stdinJson, extraEnv = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [hookBin, mode], {
        env: {
          ...process.env,
          LONG_TIGRAVITY_ACTIVITY_FILE: actFile,
          ANTIGRAVITY_LS_ADDRESS: "127.0.0.1:59999",
          ANTIGRAVITY_CSRF_TOKEN: "tok-123",
          ...extraEnv,
        },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (d) => {
        out += d.toString("utf8");
      });
      child.on("close", (code) => resolve({ code, out: out.trim() }));
      child.on("error", reject);
      child.stdin.end(stdinJson);
    });
  }

  try {
    const startRes = await runHook("start", JSON.stringify({ conversationId: "conv-1" }));
    assert.equal(startRes.code, 0);
    assert.equal(startRes.out, "{}");

    const afterStart = JSON.parse(fs.readFileSync(actFile, "utf8"));
    assert.equal(typeof afterStart.active["conv-1"], "number");
    assert.equal(afterStart.lsAddress, "127.0.0.1:59999");
    assert.equal(afterStart.csrfToken, "tok-123");

    const stopRes = await runHook("stop", JSON.stringify({ conversationId: "conv-1" }));
    assert.equal(stopRes.code, 0);
    assert.deepEqual(JSON.parse(stopRes.out), { decision: "allow" });

    const afterStop = JSON.parse(fs.readFileSync(actFile, "utf8"));
    assert.equal(afterStop.active["conv-1"], undefined);

    const badRes = await runHook("stop", "{not valid json");
    assert.equal(badRes.code, 0);
    assert.deepEqual(JSON.parse(badRes.out), { decision: "allow" });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("history-store records samples with deduplication and estimates burn rate & ETA", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lt-hist-test-"));
  const histFile = path.join(tempDir, "history.json");
  let fakeNow = 1_700_000_000_000;

  try {
    const store = createHistoryStore({
      filePath: histFile,
      nowFn: () => fakeNow,
    });

    store.recordSnapshot({
      status: "ok",
      isDemo: false,
      quotas: [{ id: "gemini-5h", remainingPercent: 80, resetAt: "2026-12-09T10:00:00Z" }],
    });

    // Immediate identical sample within 120s is deduplicated
    fakeNow += 30_000;
    store.recordSnapshot({
      status: "ok",
      isDemo: false,
      quotas: [{ id: "gemini-5h", remainingPercent: 80, resetAt: "2026-12-09T10:00:00Z" }],
    });

    // After 30 minutes and 10% drop => burn rate = 20%/h, remaining 70% => 210m (3h 30m)
    fakeNow += 30 * 60 * 1000;
    store.recordSnapshot({
      status: "ok",
      isDemo: false,
      quotas: [{ id: "gemini-5h", remainingPercent: 70, resetAt: "2026-12-09T10:00:00Z" }],
    });

    const summary = store.getTrendSummary([
      { id: "gemini-5h", remainingPercent: 70, resetAt: "2026-12-09T10:00:00Z" },
    ]);
    assert.equal(summary.sampleCount, 2);
    assert.equal(summary.buckets["gemini-5h"].points.length, 2);
    assert.equal(summary.buckets["gemini-5h"].burnRatePerHour, 19.67);
    assert.match(summary.buckets["gemini-5h"].etaText, /后耗尽/);

    const demoHist = getDemoHistory(fakeNow);
    assert.ok(demoHist.buckets["3p-5h"].etaText);
    assert.ok(analyzeQuotaHistory([], []).sampleCount === 0);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("parseQuotaPayload safely parses nested JSON, array JSON, and null fields", () => {
  const nestedJson = JSON.stringify({
    plan: "Google AI Pro",
    aiCredits: { remaining: 38, used: 12, total: 50 },
    quotas: [
      {
        modelGroup: "Gemini 4 Pro / Neon",
        window: "5h",
        remainingPercent: 82,
        resetAt: "2026-12-08T14:00:00Z",
      },
      {
        name: "Gemini 4 Hydrogen",
        period: "Weekly",
        usedPercent: 25,
        reset_at: null,
      },
      {
        id: "partner-bucket",
        remaining: 3,
        total: 10,
      },
      null,
    ],
  });

  const parsedNested = parseQuotaPayload(nestedJson, "json");
  assert.equal(parsedNested.format, "json");
  assert.equal(parsedNested.plan, "Google AI Pro");
  assert.deepEqual(parsedNested.credits, { remaining: 38, used: 12, total: 50, raw: null });
  assert.equal(parsedNested.quotas.length, 3);
  assert.equal(parsedNested.quotas[0].remainingPercent, 82);
  assert.equal(parsedNested.quotas[1].remainingPercent, 75);
  assert.equal(parsedNested.quotas[2].remainingPercent, 30);

  const parsedArray = parseQuotaPayload(JSON.stringify([{ group: "Gemini 4", remainingFraction: 0.05 }]), "json");
  assert.equal(parsedArray.quotas[0].remainingPercent, 5);
  assert.equal(parsedArray.quotas[0].status, "critical");
});

test("parseQuotaPayload unwraps agy usage --json v1.5.26 command.data.groups[].buckets[] schema", () => {
  const agyPayload = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon",
            buckets: [
              {
                id: "gemini-weekly",
                name: "Weekly Limit Remaining",
                window: "weekly",
                remaining_fraction: 0.97438,
                reset_time: "2026-12-15T09:23:28Z",
              },
              {
                id: "gemini-5h",
                name: "Five Hour Limit Remaining",
                window: "5h",
                remaining_fraction: 0.89753,
                reset_time: "2026-12-08T14:23:28Z",
              },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              {
                id: "3p-weekly",
                window: "weekly",
                remaining_fraction: 1,
                reset_time: "1970-01-01T00:00:00Z",
              },
            ],
          },
        ],
      },
    },
  });

  const parsed = parseQuotaPayload(agyPayload, "json");
  assert.equal(parsed.quotas.length, 3);
  assert.equal(parsed.quotas[0].remainingPercent, 97.4);
  assert.equal(parsed.quotas[1].remainingPercent, 89.8);
  assert.equal(parsed.quotas[2].remainingPercent, 100);
  assert.equal(parsed.quotas[2].resetAt, null);
});

test("parseQuotaPayload falls back cleanly to plain-text parsing", () => {
  const plainText = [
    "\u001b[32mPlan: Google AI Ultra\u001b[0m",
    "AI Credits: 42",
    "Gemini 4 Pro (5h): 68% remaining | resets in 2h 15m",
    "Partner Models (Weekly): 90% used, reset at 2026-12-10T00:00:00Z",
  ].join("\n");

  const parsed = parseQuotaPayload(plainText, "text");
  assert.equal(parsed.plan, "Google AI Ultra");
  assert.equal(parsed.credits?.remaining, 42);
  assert.equal(parsed.quotas[0].remainingPercent, 68);
  assert.equal(parsed.quotas[1].remainingPercent, 10);
});

test("createQuotaProvider handles missing CLI, caching, cooldown, and demo preview", async () => {
  const missingProvider = createQuotaProvider({ findBinaryFn: () => null });
  const missingSnap = await missingProvider.getQuota();
  assert.equal(missingSnap.status, "cli_missing");
  assert.match(formatQuotaSummaryText(missingSnap), /未检测到本机 `agy` CLI/);

  const demoSnap = await missingProvider.getQuota({ preview: true });
  assert.equal(demoSnap.isDemo, true);
  assert.ok(getDemoSnapshot().isDemo);

  let fakeTime = 1_700_000_000_000;
  let execCalls = 0;
  const cachedProvider = createQuotaProvider({
    findBinaryFn: () => "/usr/local/bin/agy",
    nowFn: () => fakeTime,
    cacheTtlMs: 30_000,
    minCooldownMs: 10_000,
    execFileFn: async () => {
      execCalls += 1;
      return {
        stdout: JSON.stringify({
          plan: "Google AI Pro",
          quotas: [{ group: "Gemini 4", window: "5h", remainingPercent: 88 }],
        }),
        stderr: "",
      };
    },
  });

  await cachedProvider.getQuota();
  assert.equal(execCalls, 1);

  fakeTime += 4_000;
  const cached = await cachedProvider.getQuota();
  assert.equal(cached.cached, true);
  assert.equal(execCalls, 1);

  const throttled = await cachedProvider.getQuota({ forceRefresh: true });
  assert.equal(throttled.throttled, true);
  assert.equal(execCalls, 1);
});

test("stdio MCP server smoke test verifies Long-tigravity tools, resource URI, and demo history", async () => {
  const serverPath = path.join(pluginDir, "dist", "server.cjs");
  const htmlPath = path.join(pluginDir, "dist", "app.html");
  const tempData = fs.mkdtempSync(path.join(os.tmpdir(), "lt-mcp-test-"));

  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      HOME: "/nonexistent",
      PLUGIN_DATA: tempData,
      LONG_TIGRAVITY_NO_AUTO_START: "1",
      QUOTA_APP_HTML: htmlPath,
      QUOTA_HUD_PID_FILE: path.join(tempData, "hud.pid"),
      QUOTA_HUD_ACTIVITY_FILE: path.join(tempData, "activity.json"),
      QUOTA_HUD_STATE_FILE: path.join(tempData, "hud-state.json"),
      QUOTA_HISTORY_FILE: path.join(tempData, "history.json"),
      AGY_BIN: "/nonexistent/path/agy",
      PATH: "/usr/bin:/bin",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const pending = new Map();
  let stdoutBuffer = "";

  child.stdout.on("data", (chunk) => {
    stdoutBuffer += chunk.toString("utf8");
    let newlineIdx;
    while ((newlineIdx = stdoutBuffer.indexOf("\n")) !== -1) {
      const line = stdoutBuffer.slice(0, newlineIdx).trim();
      stdoutBuffer = stdoutBuffer.slice(newlineIdx + 1);
      if (!line) continue;
      const parsed = JSON.parse(line);
      if (parsed.id !== undefined && pending.has(parsed.id)) {
        const { resolve, reject } = pending.get(parsed.id);
        pending.delete(parsed.id);
        if (parsed.error) reject(new Error(JSON.stringify(parsed.error)));
        else resolve(parsed.result);
      }
    }
  });

  let nextId = 1;
  function sendRequest(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${method}`));
      }, 5000);
      pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  try {
    const initResult = await sendRequest("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {
        extensions: {
          "io.modelcontextprotocol/ui": {
            mimeTypes: ["text/html;profile=mcp-app"],
          },
        },
      },
      clientInfo: { name: "test-client", version: "1.0.0" },
    });
    assert.equal(initResult.serverInfo.name, "long-tigravity");

    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} })}\n`);

    const toolsList = await sendRequest("tools/list");
    const toolsByName = new Map(toolsList.tools.map((t) => [t.name, t]));
    assert.equal(toolsByName.get("open_quota_panel")?._meta?.ui?.resourceUri, "ui://long-tigravity/app.html");

    const hudStatus = await sendRequest("tools/call", {
      name: "toggle_floating_hud",
      arguments: { action: "status" },
    });
    assert.equal(hudStatus.structuredContent.running, false);
    assert.equal(hudStatus.structuredContent.workingRefreshSec, 30);

    const readRes = await sendRequest("resources/read", {
      uri: "ui://long-tigravity/app.html",
    });
    assert.ok(readRes.contents[0].text.includes("Long-tigravity"));

    const demoCall = await sendRequest("tools/call", {
      name: "open_quota_panel",
      arguments: { preview: true },
    });
    assert.equal(demoCall.structuredContent.isDemo, true);
    assert.ok(demoCall.structuredContent.history?.buckets?.["3p-5h"]?.etaText);
  } finally {
    child.kill("SIGTERM");
    try {
      fs.rmSync(tempData, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file lock during process exit
    }
  }
});

test("Windows cross-platform helpers resolve agy.cmd and .exe HUD paths accurately", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lt-win-path-"));
  const fakeBinDir = path.join(tempDir, "bin");
  fs.mkdirSync(fakeBinDir, { recursive: true });
  const agyCmdPath = path.join(fakeBinDir, "agy.cmd");
  fs.writeFileSync(agyCmdPath, "@echo off\r\n");

  try {
    const found = findAgyBinary(
      { Path: `${path.join(tempDir, "missing")};${fakeBinDir}`, USERPROFILE: tempDir },
      "win32",
    );
    assert.equal(path.normalize(found), path.normalize(agyCmdPath));

    const winPaths = resolveHudPaths(
      { PLUGIN_DATA: tempDir, QUOTA_HUD_BIN: "C:\\plugins\\long-tigravity\\dist\\quota-hud" },
      "win32",
    );
    assert.equal(winPaths.hudBin, "C:\\plugins\\long-tigravity\\dist\\quota-hud.exe");
    assert.equal(winPaths.targetProcessName, "Antigravity");

    const macPaths = resolveHudPaths(
      { PLUGIN_DATA: "/tmp/lt-data", QUOTA_HUD_BIN: "/tmp/long-tigravity/dist/quota-hud" },
      "darwin",
    );
    assert.equal(macPaths.hudBin, "/tmp/long-tigravity/dist/quota-hud");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
