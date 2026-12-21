import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const ANSI_ESCAPE_RE = /\u001b\[[0-9;?]*[A-Za-z]/g;
const MAX_EXCERPT_LEN = 2000;
const MAX_ERROR_LEN = 500;
const DEFAULT_CACHE_TTL_MS = 30_000;
const DEFAULT_MIN_COOLDOWN_MS = 10_000;
const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_LOW_QUOTA_THRESHOLD = 15;

/**
 * Strip ANSI escape sequences and trim surrounding whitespace.
 */
export function stripAnsi(text) {
  if (typeof text !== "string") return "";
  return text.replace(ANSI_ESCAPE_RE, "").trim();
}

/**
 * Truncate text safely to a maximum length.
 */
function truncateText(text, maxLen) {
  if (typeof text !== "string") return "";
  const cleaned = stripAnsi(text);
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3)}...`;
}

function isExecutableFile(filePath, platform = process.platform) {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    if (platform === "win32") return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Locate the `agy` CLI executable from AGY_BIN, PATH, or standard macOS/Linux/Windows paths.
 */
export function findAgyBinary(env = process.env, platform = process.platform) {
  if (env.AGY_BIN && isExecutableFile(env.AGY_BIN, platform)) {
    return env.AGY_BIN;
  }

  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  const rawPath = env.PATH || env.Path || "";
  const pathDirs = rawPath.split(isWin ? ";" : path.delimiter).filter(Boolean);
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();
  const joinForDir = (dir, name) => {
    const dirIsWin = isWin && (/^[A-Za-z]:/.test(dir) || dir.includes("\\") || process.platform === "win32");
    return (dirIsWin ? path.win32 : path.posix).join(dir, name);
  };

  const searchDirs = isWin
    ? [
        ...pathDirs,
        pathApi.join(homeDir, ".local", "bin"),
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "Programs", "antigravity") : null,
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "antigravity", "bin") : null,
        env.APPDATA ? pathApi.join(env.APPDATA, "npm") : null,
      ].filter(Boolean)
    : [
        ...pathDirs,
        pathApi.join(homeDir, ".local", "bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
      ];

  const fileNames = isWin ? ["agy.exe", "agy.cmd", "agy.bat", "agy"] : ["agy"];
  const seen = new Set();

  for (const dir of searchDirs) {
    for (const name of fileNames) {
      const candidate = joinForDir(dir, name);
      const normKey = isWin ? candidate.toLowerCase() : candidate;
      if (seen.has(normKey)) continue;
      seen.add(normKey);
      if (isExecutableFile(candidate, platform)) {
        return candidate;
      }
    }
  }
  return null;
}

function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const clamped = Math.max(0, Math.min(100, value));
  return Math.round(clamped * 10) / 10;
}

function toFiniteNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/%$/, "");
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function pickFirstString(obj, keys) {
  if (!obj || typeof obj !== "object") return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function pickFirstNumber(obj, keys) {
  if (!obj || typeof obj !== "object") return null;
  for (const key of keys) {
    const num = toFiniteNumber(obj[key]);
    if (num !== null) return num;
  }
  return null;
}

function deriveStatusFromPercent(percent, lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD) {
  if (percent === null || percent === undefined) return "unknown";
  const threshold = Number.isFinite(Number(lowThreshold)) ? Number(lowThreshold) : DEFAULT_LOW_QUOTA_THRESHOLD;
  const warningThreshold = Math.max(30, threshold + 15);
  if (percent <= threshold) return "critical";
  if (percent <= warningThreshold) return "warning";
  return "ok";
}

function applyLowThresholdToSnapshot(snapshot, lowThreshold) {
  if (!snapshot || !Array.isArray(snapshot.quotas)) return snapshot;
  const nextQuotas = snapshot.quotas.map((item) => ({
    ...item,
    status: deriveStatusFromPercent(item?.remainingPercent, lowThreshold),
  }));
  return {
    ...snapshot,
    quotas: nextQuotas,
  };
}

function writeJsonAtomicSync(targetPath, payload) {
  if (!targetPath) return;
  try {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const content = `${JSON.stringify(payload)}\n`;
    const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    try {
      fs.renameSync(tmp, targetPath);
    } catch {
      fs.writeFileSync(targetPath, content, { mode: 0o600 });
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Ignore cleanup failure
      }
    }
  } catch {
    // Best-effort cache write
  }
}

function readSnapshotCacheSync(cacheFile) {
  if (!cacheFile) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.status === "ok" &&
      !parsed.isDemo &&
      Array.isArray(parsed.quotas) &&
      parsed.quotas.length > 0 &&
      typeof parsed.checkedAt === "string"
    ) {
      const checkedAtMs = Date.parse(parsed.checkedAt);
      if (Number.isFinite(checkedAtMs)) {
        return { snapshot: parsed, checkedAtMs };
      }
    }
  } catch {
    // Missing or invalid cache file
  }
  return null;
}

export function formatRelativeResetText(resetAt, remainingPercent, locale = "zh", nowMs = Date.now()) {
  const isEn = locale === "en";
  if (!resetAt) {
    if (remainingPercent === 100) return isEn ? "Full" : "满额未消耗";
    return isEn ? "Reset unknown" : "重置未知";
  }
  const targetMs = Date.parse(resetAt);
  if (!Number.isFinite(targetMs)) {
    return isEn ? `Resets: ${resetAt}` : `重置: ${resetAt}`;
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return isEn ? "Resetting soon" : "即将重置";
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  let rel;
  if (days > 0) rel = `${days}d${hours}h`;
  else if (hours > 0) rel = `${hours}h${mins}m`;
  else rel = `${mins}m`;
  return isEn ? `resets in ${rel}` : `${rel} 后重置`;
}

function extractRemainingPercent(item) {
  if (!item || typeof item !== "object") return null;

  const directPct = pickFirstNumber(item, [
    "remainingPercent",
    "remaining_percent",
    "remainingPct",
    "remaining_pct",
    "percentRemaining",
    "percent_remaining",
    "percentage",
  ]);
  if (directPct !== null) {
    return clampPercent(directPct);
  }

  const fraction = pickFirstNumber(item, [
    "remainingFraction",
    "remaining_fraction",
    "fractionRemaining",
    "fraction_remaining",
  ]);
  if (fraction !== null) {
    return clampPercent(fraction <= 1 ? fraction * 100 : fraction);
  }

  const usedPct = pickFirstNumber(item, [
    "usedPercent",
    "used_percent",
    "usedPct",
    "used_pct",
    "percentUsed",
    "percent_used",
  ]);
  if (usedPct !== null) {
    return clampPercent(100 - usedPct);
  }

  const remaining = pickFirstNumber(item, [
    "remaining",
    "remainingCount",
    "remaining_count",
    "left",
  ]);
  const total = pickFirstNumber(item, [
    "total",
    "totalCount",
    "total_count",
    "limitCount",
    "limit_count",
    "quota",
    "max",
  ]);
  if (remaining !== null && total !== null && total > 0) {
    return clampPercent((remaining / total) * 100);
  }

  const used = pickFirstNumber(item, ["used", "usedCount", "used_count", "consumed"]);
  if (used !== null && total !== null && total > 0) {
    return clampPercent(((total - used) / total) * 100);
  }

  return null;
}

function isEpochZeroReset(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return false;
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts) && ts <= 0;
}

function normalizeResetAt(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  return isEpochZeroReset(trimmed) ? null : trimmed;
}

function normalizeQuotaItem(item, index, lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD) {
  if (!item || typeof item !== "object") return null;

  const group =
    pickFirstString(item, [
      "modelGroup",
      "model_group",
      "group",
      "model",
      "name",
      "label",
      "id",
      "bucket",
    ]) || `Model Group ${index + 1}`;

  const windowLabel = pickFirstString(item, [
    "window",
    "limitType",
    "limit_type",
    "period",
    "interval",
    "limit",
    "bucketType",
  ]);

  const remainingPercent = extractRemainingPercent(item);
  const remainingCount = pickFirstNumber(item, [
    "remainingCount",
    "remaining_count",
    "remaining",
    "left",
  ]);
  const totalCount = pickFirstNumber(item, [
    "totalCount",
    "total_count",
    "limitCount",
    "limit_count",
    "total",
    "max",
  ]);

  let remainingText = pickFirstString(item, ["remainingText", "remaining_text", "display"]);
  if (!remainingText) {
    if (remainingCount !== null && totalCount !== null) {
      remainingText = `${remainingCount} / ${totalCount}`;
    } else if (remainingCount !== null && remainingPercent === null) {
      remainingText = String(remainingCount);
    }
  }

  const rawResetAt = pickFirstString(item, [
    "resetAt",
    "reset_at",
    "resetsAt",
    "resets_at",
    "resetTime",
    "reset_time",
    "nextReset",
    "next_reset",
    "resetIn",
    "reset_in",
  ]);
  const resetAt = normalizeResetAt(rawResetAt);

  return {
    id:
      pickFirstString(item, ["id"]) ||
      `${group}-${windowLabel || index}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    group,
    window: windowLabel,
    bucketName: pickFirstString(item, ["bucketName", "bucket_name"]),
    modelsSummary: pickFirstString(item, ["modelsSummary", "models_summary"]),
    description: pickFirstString(item, ["description"]),
    remainingPercent,
    remainingText,
    resetAt,
    status: deriveStatusFromPercent(remainingPercent, lowThreshold),
  };
}

function extractGroupedBuckets(rootObj, commandData, lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD) {
  const candidateGroups = [commandData?.groups, rootObj?.groups].find(
    (groups) => Array.isArray(groups) && groups.some((g) => Array.isArray(g?.buckets)),
  );
  if (!candidateGroups) return [];

  const flattened = [];
  for (let gIdx = 0; gIdx < candidateGroups.length; gIdx += 1) {
    const groupObj = candidateGroups[gIdx];
    if (!groupObj || !Array.isArray(groupObj.buckets)) continue;

    const groupName =
      pickFirstString(groupObj, ["name", "group", "modelGroup", "label"]) ||
      `Model Group ${gIdx + 1}`;
    const modelsSummary = pickFirstString(groupObj, ["description"]);

    for (let bIdx = 0; bIdx < groupObj.buckets.length; bIdx += 1) {
      const bucketObj = groupObj.buckets[bIdx];
      if (!bucketObj || typeof bucketObj !== "object") continue;

      const bucketName = pickFirstString(bucketObj, ["name", "label"]);
      const windowLabel = pickFirstString(bucketObj, ["window", "limitType", "period"]) || bucketName;
      const remainingPercent = extractRemainingPercent(bucketObj);
      const rawResetAt = pickFirstString(bucketObj, [
        "reset_time",
        "resetTime",
        "resetAt",
        "reset_at",
        "resetsAt",
        "resets_at",
        "nextReset",
        "next_reset",
      ]);

      flattened.push({
        id:
          pickFirstString(bucketObj, ["id"]) ||
          `${groupName}-${windowLabel || bIdx}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
        group: groupName,
        window: windowLabel,
        bucketName,
        modelsSummary,
        description: pickFirstString(bucketObj, ["description"]),
        remainingPercent,
        remainingText: null,
        resetAt: normalizeResetAt(rawResetAt),
        status: deriveStatusFromPercent(remainingPercent, lowThreshold),
      });
    }
  }
  return flattened;
}

function extractCredits(root) {
  if (!root || typeof root !== "object") return null;

  const creditKeys = [
    "aiCredits",
    "ai_credits",
    "credits",
    "creditBalance",
    "credit_balance",
    "remainingCredits",
    "remaining_credits",
  ];

  for (const key of creditKeys) {
    const val = root[key];
    if (val === null || val === undefined) continue;
    const directNum = toFiniteNumber(val);
    if (directNum !== null) {
      return { remaining: directNum, used: null, total: null, raw: String(val) };
    }
    if (typeof val === "object") {
      const remaining = pickFirstNumber(val, ["remaining", "balance", "available", "left"]);
      const used = pickFirstNumber(val, ["used", "consumed"]);
      const total = pickFirstNumber(val, ["total", "limit", "granted"]);
      if (remaining !== null || used !== null || total !== null) {
        return { remaining, used, total, raw: null };
      }
    }
  }
  return null;
}

function extractJsonCandidate(rawText) {
  const cleaned = stripAnsi(rawText);
  if (!cleaned) return null;

  try {
    return JSON.parse(cleaned);
  } catch {
    // Try extracting the outermost JSON object or array if log lines surround it.
    const firstObj = cleaned.indexOf("{");
    const lastObj = cleaned.lastIndexOf("}");
    if (firstObj !== -1 && lastObj > firstObj) {
      try {
        return JSON.parse(cleaned.slice(firstObj, lastObj + 1));
      } catch {
        // Ignore and try array bounds
      }
    }
    const firstArr = cleaned.indexOf("[");
    const lastArr = cleaned.lastIndexOf("]");
    if (firstArr !== -1 && lastArr > firstArr) {
      try {
        return JSON.parse(cleaned.slice(firstArr, lastArr + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractItemsArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== "object") return [];

  const candidateKeys = [
    "quotas",
    "limits",
    "models",
    "modelQuotas",
    "model_quotas",
    "groups",
    "items",
    "buckets",
  ];
  for (const key of candidateKeys) {
    if (Array.isArray(parsed[key])) {
      return parsed[key];
    }
  }

  for (const wrapperKey of ["data", "usage", "result"]) {
    const nested = parsed[wrapperKey];
    if (Array.isArray(nested)) return nested;
    if (nested && typeof nested === "object") {
      for (const key of candidateKeys) {
        if (Array.isArray(nested[key])) {
          return nested[key];
        }
      }
    }
  }
  return [];
}

function parsePlainTextUsage(rawText, lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD) {
  const cleaned = stripAnsi(rawText);
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const quotas = [];
  let credits = null;
  let plan = null;

  for (const line of lines) {
    if (!plan) {
      const planMatch = line.match(/^(?:plan|tier|subscription)\s*[:：]\s*(.+)$/i);
      if (planMatch) {
        plan = planMatch[1].trim();
        continue;
      }
    }

    if (!credits) {
      const creditMatch = line.match(/(?:ai\s*credits?|credits?)\s*[:：]?\s*(\d+(?:\.\d+)?)/i);
      if (creditMatch) {
        credits = {
          remaining: Number(creditMatch[1]),
          used: null,
          total: null,
          raw: line,
        };
      }
    }

    const pctMatch = line.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
    if (!pctMatch) continue;

    const rawPct = Number(pctMatch[1]);
    const isUsed = /\bused\b/i.test(line) && !/\b(?:left|remaining)\b/i.test(line);
    const remainingPercent = clampPercent(isUsed ? 100 - rawPct : rawPct);

    const resetMatch = line.match(
      /(?:resets?\s*(?:at|in)?|reset\s*time)\s*[:：]?\s*([0-9TZ:.\-+]+|[^,|]+?)(?:\s*$|\s*\||\s*,)/i,
    );
    const windowMatch = line.match(/\b(5\s*h(?:ours?)?|weekly|daily|hourly|session|7d)\b/i);

    const prefix = line
      .slice(0, pctMatch.index)
      .replace(/[|:\-–—]+$/g, "")
      .trim();

    const group = prefix
      ? prefix.replace(/\s*\([^)]*\)\s*$/, "").trim() || `Quota ${quotas.length + 1}`
      : `Quota ${quotas.length + 1}`;

    quotas.push({
      id: `${group}-${quotas.length}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
      group,
      window: windowMatch ? windowMatch[1] : null,
      remainingPercent,
      remainingText: null,
      resetAt: resetMatch ? resetMatch[1].trim() : null,
      status: deriveStatusFromPercent(remainingPercent, lowThreshold),
    });
  }

  return {
    plan,
    credits,
    quotas,
    rawExcerpt: truncateText(cleaned, MAX_EXCERPT_LEN),
  };
}

/**
 * Safely parse raw JSON or plain-text output from `agy usage`.
 * Never throws; always returns a normalized object with null fallbacks.
 */
export function parseQuotaPayload(
  rawOutput,
  formatHint = "auto",
  { lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD } = {},
) {
  const cleaned = stripAnsi(rawOutput);
  if (!cleaned) {
    return {
      format: "empty",
      plan: null,
      credits: null,
      quotas: [],
      rawExcerpt: "",
    };
  }

  if (formatHint === "json" || formatHint === "auto") {
    const parsed = extractJsonCandidate(cleaned);
    if (parsed !== null) {
      const rootObj = Array.isArray(parsed) ? {} : parsed;
      const commandData =
        rootObj.command?.data &&
        typeof rootObj.command.data === "object" &&
        !Array.isArray(rootObj.command.data)
          ? rootObj.command.data
          : null;
      const nestedRoot =
        commandData ||
        (rootObj.data && typeof rootObj.data === "object" && !Array.isArray(rootObj.data)
          ? rootObj.data
          : rootObj.usage && typeof rootObj.usage === "object" && !Array.isArray(rootObj.usage)
            ? rootObj.usage
            : rootObj);

      let quotas = extractGroupedBuckets(rootObj, commandData, lowThreshold);
      if (quotas.length === 0) {
        const rawItems = extractItemsArray(parsed);
        quotas = rawItems
          .map((item, idx) => normalizeQuotaItem(item, idx, lowThreshold))
          .filter(Boolean);
      }

      const plan =
        pickFirstString(rootObj, ["plan", "tier", "subscription", "planName", "plan_name"]) ||
        pickFirstString(nestedRoot, ["plan", "tier", "subscription", "planName", "plan_name"]);

      const credits =
        extractCredits(rootObj) || extractCredits(nestedRoot) || extractCredits(commandData);

      if (quotas.length === 0 && typeof rootObj.response === "string" && rootObj.response.trim()) {
        const responseFallback = parsePlainTextUsage(rootObj.response, lowThreshold);
        if (responseFallback.quotas.length > 0 || responseFallback.credits || responseFallback.plan) {
          return {
            format: "json",
            plan: plan || responseFallback.plan,
            credits: credits || responseFallback.credits,
            quotas: responseFallback.quotas,
            rawExcerpt: truncateText(cleaned, MAX_EXCERPT_LEN),
          };
        }
      }

      return {
        format: "json",
        plan,
        credits,
        quotas,
        rawExcerpt: truncateText(cleaned, MAX_EXCERPT_LEN),
      };
    }
  }

  const textResult = parsePlainTextUsage(cleaned, lowThreshold);
  return {
    format: "text",
    ...textResult,
  };
}

/**
 * Return a clearly labeled sample snapshot so the user can preview and style the UI
 * before installing or signing into `agy`.
 */
export function getDemoSnapshot(nowMs = Date.now()) {
  const in3h = new Date(nowMs + 3 * 3600 * 1000 + 25 * 60 * 1000).toISOString();
  const in4d = new Date(nowMs + 4 * 24 * 3600 * 1000).toISOString();

  return {
    status: "demo",
    isDemo: true,
    source: "demo-preview",
    checkedAt: new Date(nowMs).toISOString(),
    cached: false,
    throttled: false,
    cacheAgeSec: 0,
    cooldownRemainingSec: 0,
    plan: "Google AI Pro (示例数据)",
    credits: {
      remaining: 42,
      used: 8,
      total: 50,
      raw: "42 / 50",
    },
    quotas: [
      {
        id: "gemini-4-neon-pro-5h",
        group: "Gemini 4 Pro / Neon",
        window: "5h 滚动窗口",
        remainingPercent: 78,
        remainingText: null,
        resetAt: in3h,
        status: "ok",
      },
      {
        id: "gemini-4-neon-pro-weekly",
        group: "Gemini 4 Pro / Neon",
        window: "Weekly 每周限额",
        remainingPercent: 64,
        remainingText: null,
        resetAt: in4d,
        status: "ok",
      },
      {
        id: "gemini-4-hydrogen",
        group: "Gemini 4 Hydrogen",
        window: "5h 滚动窗口",
        remainingPercent: 95,
        remainingText: null,
        resetAt: in3h,
        status: "ok",
      },
      {
        id: "partner-models",
        group: "Partner Models (Claude / GPT)",
        window: "Weekly 每周限额",
        remainingPercent: 22,
        remainingText: null,
        resetAt: in4d,
        status: "warning",
      },
    ],
    message:
      "当前为示例预览数据（Demo Preview），仅用于查看与调整插件界面样式；点击「刷新」将读取本机 `agy usage` 实时额度。",
    hints: [
      "如需查看真实额度，请先安装 Antigravity CLI (`agy`) 并完成登录。",
    ],
    errorDetail: null,
    rawExcerpt: "",
  };
}

function classifyCliError(combinedText) {
  const lower = combinedText.toLowerCase();
  if (
    lower.includes("api key") ||
    lower.includes("aistudio.google.com") ||
    lower.includes("gemini_api_key") ||
    lower.includes("not available when you sign in with a gemini api key")
  ) {
    return "api_key_mode";
  }
  const authPhrases = [
    "not authenticated",
    "not logged in",
    "please log in",
    "please login",
    "please sign in",
    "sign in required",
    "login required",
    "unauthorized",
    "no saved session",
    "session expired",
    "authentication required",
    "authentication failed",
    "run `agy` to sign in",
  ];
  if (authPhrases.some((phrase) => lower.includes(phrase))) {
    return "auth_required";
  }
  return "error";
}

function isUnknownFlagError(combinedText) {
  const lower = combinedText.toLowerCase();
  const flagPhrases = [
    "unknown flag",
    "unknown option",
    "unrecognized option",
    "unexpected argument",
    "flag provided but not defined",
    "invalid option",
    "does not take any arguments",
  ];
  return flagPhrases.some((phrase) => lower.includes(phrase));
}

function defaultSnapshotCacheFile(env = process.env) {
  if (env.QUOTA_SNAPSHOT_CACHE_FILE) {
    return path.resolve(env.QUOTA_SNAPSHOT_CACHE_FILE);
  }
  const pluginDataDir = env.PLUGIN_DATA
    ? path.resolve(env.PLUGIN_DATA)
    : path.resolve(env.USERPROFILE || env.HOME || os.homedir(), ".gemini", "antigravity", "plugin_data", "long-tigravity");
  return path.resolve(pluginDataDir, "last-snapshot.json");
}

/**
 * Create an on-demand quota provider with response caching, shared disk cache, and cooldown throttling.
 */
export function createQuotaProvider(options = {}) {
  const execFileFn = options.execFileFn || execFileAsync;
  const findBinaryFn = options.findBinaryFn || findAgyBinary;
  const nowFn = options.nowFn || (() => Date.now());
  const env = options.env || process.env;
  const snapshotCacheFile =
    options.snapshotCacheFile === null
      ? null
      : options.snapshotCacheFile
        ? path.resolve(options.snapshotCacheFile)
        : defaultSnapshotCacheFile(env);
  const getLowThreshold =
    typeof options.getLowThreshold === "function"
      ? options.getLowThreshold
      : () =>
          Number.isFinite(Number(options.lowThreshold))
            ? Number(options.lowThreshold)
            : DEFAULT_LOW_QUOTA_THRESHOLD;

  const envTtl = Number(env.QUOTA_CACHE_TTL_SEC);
  const envCooldown = Number(env.QUOTA_MIN_COOLDOWN_SEC);
  const cacheTtlMs =
    options.cacheTtlMs ??
    (Number.isFinite(envTtl) && envTtl > 0 ? Math.max(5_000, envTtl * 1000) : DEFAULT_CACHE_TTL_MS);
  const minCooldownMs =
    options.minCooldownMs ??
    (Number.isFinite(envCooldown) && envCooldown > 0
      ? Math.max(5_000, envCooldown * 1000)
      : DEFAULT_MIN_COOLDOWN_MS);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let cachedSnapshot = null;
  let cachedAtMs = 0;
  let inFlight = null;

  function buildErrorSnapshot({ status, message, hints = [], errorDetail = null, rawExcerpt = "" }) {
    return {
      status,
      isDemo: false,
      source: "agy-cli",
      checkedAt: new Date(nowFn()).toISOString(),
      cached: false,
      throttled: false,
      cacheAgeSec: 0,
      cooldownRemainingSec: 0,
      plan: null,
      credits: null,
      quotas: [],
      message,
      hints,
      errorDetail,
      rawExcerpt,
    };
  }

  async function runCliUsage(agyPath) {
    const execOptions = {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      env,
      windowsHide: true,
      ...(process.platform === "win32" && /\.(cmd|bat)$/i.test(agyPath) ? { shell: true } : {}),
    };
    try {
      const { stdout = "", stderr = "" } = await execFileFn(agyPath, ["usage", "--json"], execOptions);
      return { ok: true, formatHint: "json", stdout: String(stdout), stderr: String(stderr) };
    } catch (err) {
      const stdout = String(err?.stdout || "");
      const stderr = String(err?.stderr || err?.message || "");
      const combined = `${stdout}\n${stderr}`.trim();

      if (isUnknownFlagError(combined)) {
        try {
          const fallback = await execFileFn(agyPath, ["usage"], execOptions);
          return {
            ok: true,
            formatHint: "text",
            stdout: String(fallback.stdout || ""),
            stderr: String(fallback.stderr || ""),
          };
        } catch (fallbackErr) {
          return {
            ok: false,
            timedOut: Boolean(fallbackErr?.killed || fallbackErr?.signal === "SIGTERM"),
            stdout: String(fallbackErr?.stdout || ""),
            stderr: String(fallbackErr?.stderr || fallbackErr?.message || ""),
          };
        }
      }

      return {
        ok: false,
        timedOut: Boolean(err?.killed || err?.signal === "SIGTERM"),
        stdout,
        stderr,
      };
    }
  }

  async function fetchFreshSnapshot() {
    const agyPath = findBinaryFn(env);
    if (!agyPath) {
      return buildErrorSnapshot({
        status: "cli_missing",
        message: "未检测到本机 `agy` CLI，无法直接拉取实时额度（当前 Antigravity 桌面端插件暂未提供公开的宿主额度读取 API）。",
        hints: [
          "macOS / Linux 安装 Antigravity CLI：`curl -fsSL https://antigravity.google/cli/install.sh | bash`；Windows 请按官方指引安装 `agy` 并确保其在 PATH 中。",
          "安装后在终端运行一次 `agy` 完成账号登录，即可在本插件中查看实时剩余额度与重置时间。",
          "在完成 CLI 安装前，你也可以先点击「示例预览」查看面板布局与样式效果，或在 Antigravity Settings 页面查看官方额度。",
        ],
      });
    }

    const cliResult = await runCliUsage(agyPath);
    if (!cliResult.ok) {
      const combined = stripAnsi(`${cliResult.stdout}\n${cliResult.stderr}`);
      const status = cliResult.timedOut ? "error" : classifyCliError(combined);

      if (status === "auth_required") {
        return buildErrorSnapshot({
          status,
          message: "本机 `agy` CLI 尚未登录或登录态已失效。",
          hints: [
            "请在终端执行 `agy` 并按提示完成 Google 账号登录。",
            "登录完成后回到本面板点击「刷新」。",
          ],
          errorDetail: truncateText(combined, MAX_ERROR_LEN),
          rawExcerpt: truncateText(combined, MAX_EXCERPT_LEN),
        });
      }

      if (status === "api_key_mode") {
        return buildErrorSnapshot({
          status,
          message: "当前 `agy` 使用 Gemini API Key 模式，官方 `agy usage` 不支持该模式的套餐额度查询。",
          hints: [
            "请前往 Google AI Studio (https://aistudio.google.com/usage) 查看 API Key 用量。",
            "如需使用订阅套餐额度，请在 `~/.gemini/antigravity-cli/settings.json` 中移除 `modelProvider: \"gemini\"` 并使用 Google OAuth 登录。",
          ],
          errorDetail: truncateText(combined, MAX_ERROR_LEN),
          rawExcerpt: truncateText(combined, MAX_EXCERPT_LEN),
        });
      }

      return buildErrorSnapshot({
        status: "error",
        message: cliResult.timedOut
          ? "`agy usage` 查询超时，请稍后重试。"
          : "执行 `agy usage` 查询额度失败。",
        hints: [
          "可在终端手动运行 `agy usage` 检查输出与网络状态。",
          "请勿高频连续刷新，避免触发账号接口限流。",
        ],
        errorDetail: truncateText(combined || "Unknown CLI error", MAX_ERROR_LEN),
        rawExcerpt: truncateText(combined, MAX_EXCERPT_LEN),
      });
    }

    const lowThreshold = getLowThreshold();
    const parsed = parseQuotaPayload(cliResult.stdout || cliResult.stderr, cliResult.formatHint, {
      lowThreshold,
    });
    const hasUsefulData =
      parsed.quotas.length > 0 || parsed.credits !== null || Boolean(parsed.plan);

    if (!hasUsefulData) {
      return buildErrorSnapshot({
        status: "error",
        message: "`agy usage` 已执行，但未解析到可识别的额度或 Credits 字段。",
        hints: [
          "已保留截断后的原始输出供排查；你可在 `src/quota-provider.mjs` 中补充字段映射。",
        ],
        errorDetail: "Unrecognized `agy usage` output schema",
        rawExcerpt: parsed.rawExcerpt || truncateText(cliResult.stdout, MAX_EXCERPT_LEN),
      });
    }

    return {
      status: "ok",
      isDemo: false,
      source: "agy-cli",
      checkedAt: new Date(nowFn()).toISOString(),
      cached: false,
      throttled: false,
      cacheAgeSec: 0,
      cooldownRemainingSec: 0,
      plan: parsed.plan,
      credits: parsed.credits,
      quotas: parsed.quotas,
      message: null,
      hints: [],
      errorDetail: null,
      rawExcerpt: parsed.rawExcerpt,
    };
  }

  return {
    async getQuota({ forceRefresh = false, preview = false } = {}) {
      if (preview) {
        return getDemoSnapshot(nowFn());
      }

      const now = nowFn();
      const lowThreshold = getLowThreshold();

      // Check in-memory cache first, then shared cross-process snapshot cache file
      let candidateSnap = cachedSnapshot;
      let candidateAtMs = cachedAtMs;
      if (snapshotCacheFile && (!candidateSnap || candidateSnap.status !== "ok")) {
        const diskCache = readSnapshotCacheSync(snapshotCacheFile);
        if (diskCache && (!candidateSnap || diskCache.checkedAtMs >= candidateAtMs)) {
          candidateSnap = diskCache.snapshot;
          candidateAtMs = diskCache.checkedAtMs;
        }
      } else if (snapshotCacheFile && candidateSnap) {
        const diskCache = readSnapshotCacheSync(snapshotCacheFile);
        if (diskCache && diskCache.checkedAtMs > candidateAtMs) {
          candidateSnap = diskCache.snapshot;
          candidateAtMs = diskCache.checkedAtMs;
        }
      }

      if (candidateSnap) {
        const rawAgeMs = now - candidateAtMs;
        if (rawAgeMs >= -60_000) {
          const ageMs = Math.max(0, rawAgeMs);
          if (!forceRefresh && ageMs < cacheTtlMs) {
            return {
              ...applyLowThresholdToSnapshot(candidateSnap, lowThreshold),
              cached: true,
              throttled: false,
              cacheAgeSec: Math.floor(ageMs / 1000),
              cooldownRemainingSec: 0,
            };
          }
          if (forceRefresh && ageMs < minCooldownMs) {
            const remainingSec = Math.max(1, Math.ceil((minCooldownMs - ageMs) / 1000));
            return {
              ...applyLowThresholdToSnapshot(candidateSnap, lowThreshold),
              cached: true,
              throttled: true,
              cacheAgeSec: Math.floor(ageMs / 1000),
              cooldownRemainingSec: remainingSec,
              message: `刷新过于频繁，已返回缓存数据（冷却保护剩余 ${remainingSec} 秒，避免高频请求）。`,
            };
          }
        }
      }

      if (!inFlight) {
        inFlight = (async () => {
          const snapshot = await fetchFreshSnapshot();
          cachedSnapshot = snapshot;
          cachedAtMs = nowFn();
          if (snapshot.status === "ok" && !snapshot.isDemo && snapshotCacheFile) {
            writeJsonAtomicSync(snapshotCacheFile, snapshot);
          }
          return snapshot;
        })().finally(() => {
          inFlight = null;
        });
      }

      return inFlight;
    },
  };
}

/**
 * Build a concise recommendation for agents deciding whether to continue, conserve, or switch models.
 */
export function buildQuotaRecommendation(
  snapshot,
  history = null,
  lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD,
  locale = "zh",
) {
  const isEn = locale === "en";
  const threshold = Number.isFinite(Number(lowThreshold)) ? Number(lowThreshold) : DEFAULT_LOW_QUOTA_THRESHOLD;
  const quotas = Array.isArray(snapshot?.quotas) ? snapshot.quotas : [];
  if (!snapshot || (snapshot.status !== "ok" && !snapshot.isDemo) || quotas.length === 0) {
    return {
      level: "unknown",
      reason: isEn ? "No live quota data available." : "暂无可用实时额度数据。",
      suggestedAction: isEn ? "Check agy CLI login/status before running heavy tasks." : "请先确认 agy CLI 状态后再启动大型任务。",
    };
  }

  const findBucket = (id, groupRe, winRe) =>
    quotas.find((q) => q.id === id) ||
    quotas.find((q) => groupRe.test(String(q.group || "")) && winRe.test(String(q.window || q.bucketName || ""))) ||
    null;

  const g5h = findBucket("gemini-5h", /gemini/i, /5h|five\s*hour/i);
  const gw = findBucket("gemini-weekly", /gemini/i, /week/i);
  const c5h = findBucket("3p-5h", /claude|gpt|partner|3p/i, /5h|five\s*hour/i);
  const cw = findBucket("3p-weekly", /claude|gpt|partner|3p/i, /week/i);

  const geminiMin = [g5h, gw]
    .map((b) => (typeof b?.remainingPercent === "number" ? b.remainingPercent : null))
    .filter((v) => v !== null);
  const partnerMin = [c5h, cw]
    .map((b) => (typeof b?.remainingPercent === "number" ? b.remainingPercent : null))
    .filter((v) => v !== null);

  const lowGemini = geminiMin.length > 0 ? Math.min(...geminiMin) : null;
  const lowPartner = partnerMin.length > 0 ? Math.min(...partnerMin) : null;

  if (lowGemini !== null && lowGemini <= threshold && lowPartner !== null && lowPartner > threshold + 15) {
    const label = lowGemini <= 0 ? (isEn ? "exhausted (0%)" : "已耗尽 (0%)") : `${lowGemini}%`;
    return {
      level: "switch_model",
      reason: isEn
        ? `Gemini quota is low (${label}) while Claude/GPT still has ${lowPartner}%+ remaining.`
        : `Gemini 额度偏低（${label}），而 Claude/GPT 仍有 ${lowPartner}%+ 余量。`,
      suggestedAction: isEn
        ? "Switch to Claude / Partner models for heavy tasks until Gemini resets."
        : "建议将大任务切换至 Claude / Partner 模型，等待 Gemini 重置。",
    };
  }

  const trendBuckets = history?.buckets || {};
  const fastBurn = quotas.find((q) => {
    const tr = q?.id ? trendBuckets[q.id] : null;
    return (
      tr &&
      tr.willExhaustBeforeReset === true &&
      typeof tr.etaMinutes === "number" &&
      tr.etaMinutes <= 60 &&
      typeof q.remainingPercent === "number" &&
      q.remainingPercent > 0
    );
  });

  if (fastBurn) {
    const tr = trendBuckets[fastBurn.id];
    const name = `${fastBurn.group}${fastBurn.window ? ` (${fastBurn.window})` : ""}`;
    return {
      level: "conserve",
      reason: isEn
        ? `${name} is burning rapidly (-${tr.burnRatePerHour}%/h, ${tr.etaText}).`
        : `${name} 消耗较快（-${tr.burnRatePerHour}%/h，${tr.etaText}）。`,
      suggestedAction: isEn
        ? "Keep tasks focused or switch to a lighter/alternate model."
        : "建议控制并发或切换到更轻量/有余量的模型。",
    };
  }

  const anyLow = quotas.find(
    (q) => typeof q?.remainingPercent === "number" && q.remainingPercent <= threshold,
  );
  if (anyLow) {
    const name = `${anyLow.group}${anyLow.window ? ` (${anyLow.window})` : ""}`;
    return {
      level: "conserve",
      reason: isEn
        ? `${name} is at ${anyLow.remainingPercent}% (≤ ${threshold}% threshold).`
        : `${name} 仅剩 ${anyLow.remainingPercent}%（≤ 预警阈值 ${threshold}%）。`,
      suggestedAction: isEn
        ? "Conserve quota or consider switching to a model group with more headroom."
        : "建议节省用量或优先使用余量更充裕的模型分组。",
    };
  }

  return {
    level: "ok",
    reason: isEn ? "All model quotas are healthy." : "当前各模型额度充足。",
    suggestedAction: isEn ? "Proceed normally." : "可正常执行任务。",
  };
}

/**
 * Format a quota snapshot into concise Markdown/plain text for the model and CLI clients.
 */
export function formatQuotaSummaryText(
  snapshot,
  { history = null, locale = "zh", nowMs = Date.now() } = {},
) {
  const isEn = locale === "en";
  if (!snapshot) return isEn ? "Unable to retrieve quota status." : "无法获取额度状态。";

  const lines = [];
  const headerTag = snapshot.isDemo
    ? isEn ? "[Demo Preview]" : "[示例预览]"
    : snapshot.throttled
      ? isEn ? `[Cooldown · ${snapshot.cooldownRemainingSec}s]` : `[冷却缓存 · ${snapshot.cooldownRemainingSec}s]`
      : snapshot.cached
        ? isEn ? `[Cached · ${snapshot.cacheAgeSec}s ago]` : `[缓存 · ${snapshot.cacheAgeSec}s 前]`
        : isEn ? "[Live]" : "[实时查询]";

  lines.push(isEn ? `Antigravity Quota Status ${headerTag}` : `Antigravity 额度状态 ${headerTag}`);
  if (snapshot.plan) lines.push(isEn ? `- Plan: ${snapshot.plan}` : `- 订阅方案: ${snapshot.plan}`);
  if (snapshot.credits && snapshot.credits.remaining !== null) {
    const creditDetail =
      snapshot.credits.total !== null
        ? `${snapshot.credits.remaining} / ${snapshot.credits.total}`
        : String(snapshot.credits.remaining);
    lines.push(isEn ? `- AI Credits remaining: ${creditDetail}` : `- AI Credits 剩余: ${creditDetail}`);
  }

  if (Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0) {
    lines.push(isEn ? "- Model quotas:" : "- 模型额度:");
    const trendBuckets = history?.buckets || {};
    for (const item of snapshot.quotas) {
      const pct = item.remainingPercent !== null ? `${item.remainingPercent}%` : item.remainingText || (isEn ? "Unknown" : "未知");
      const win = item.window ? ` (${item.window})` : "";
      const resetText = formatRelativeResetText(item.resetAt, item.remainingPercent, locale, nowMs);
      const trend = item.id ? trendBuckets[item.id] : null;
      const trendPart =
        trend && trend.burnRatePerHour && trend.etaText
          ? ` · -${trend.burnRatePerHour}%/h · ${trend.etaText}`
          : "";
      lines.push(
        isEn
          ? `  - ${item.group}${win}: ${pct} left · ${resetText}${trendPart}`
          : `  - ${item.group}${win}: 剩余 ${pct} · ${resetText}${trendPart}`,
      );
    }
  }

  if (snapshot.message) {
    lines.push(isEn ? `- Note: ${snapshot.message}` : `- 说明: ${snapshot.message}`);
  }
  if (Array.isArray(snapshot.hints) && snapshot.hints.length > 0) {
    for (const hint of snapshot.hints) {
      lines.push(`  - ${hint}`);
    }
  }
  if (snapshot.errorDetail) {
    lines.push(isEn ? `- Detail: ${snapshot.errorDetail}` : `- 详情: ${snapshot.errorDetail}`);
  }

  return lines.join("\n");
}
