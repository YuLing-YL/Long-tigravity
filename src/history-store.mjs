import fsSync from "node:fs";
import path from "node:path";

const MAX_SAMPLES = 2000;
const MAX_CONVERSATIONS = 100;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_RECORD_INTERVAL_MS = 120 * 1000;
const RESET_TOLERANCE_MS = 5 * 60 * 1000;
const LOCK_STALE_MS = 5000;
const LOCK_TIMEOUT_MS = 180;
const SLEEP_BUF = typeof SharedArrayBuffer === "function" ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSyncMs(ms) {
  if (SLEEP_BUF) {
    try {
      Atomics.wait(SLEEP_BUF, 0, 0, ms);
      return;
    } catch {
      // Fallback below if Atomics.wait is disallowed on this thread
    }
  }
  const waitUntil = Date.now() + ms;
  while (Date.now() < waitUntil) {
    // Short fallback wait
  }
}

export function isSameResetCycle(a, b, toleranceMs = RESET_TOLERANCE_MS) {
  if (!a || !b) return true;
  const tsA = Date.parse(a);
  const tsB = Date.parse(b);
  if (Number.isFinite(tsA) && Number.isFinite(tsB)) {
    return Math.abs(tsA - tsB) <= toleranceMs;
  }
  return String(a).trim() === String(b).trim();
}

export function formatEtaDuration(minutes, locale = "zh") {
  const isEn = locale === "en";
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return isEn ? "Almost depleted" : "即将耗尽";
  }
  const rounded = Math.max(1, Math.round(minutes));
  const days = Math.floor(rounded / (24 * 60));
  const hours = Math.floor((rounded % (24 * 60)) / 60);
  const mins = rounded % 60;
  if (isEn) {
    if (days > 0) return `~${days}d ${hours}h left`;
    if (hours > 0) return `~${hours}h ${mins}m left`;
    return `~${mins}m left`;
  }
  if (days > 0) return `约 ${days}d ${hours}h 后耗尽`;
  if (hours > 0) return `约 ${hours}h ${mins}m 后耗尽`;
  return `约 ${mins}m 后耗尽`;
}

function downsamplePoints(series, maxPoints) {
  if (!Array.isArray(series) || series.length <= maxPoints) return series;
  const out = [series[0]];
  const step = (series.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i += 1) {
    out.push(series[Math.round(i * step)]);
  }
  out.push(series[series.length - 1]);
  return out;
}

function analyzeSeriesForQuota(series, quota, nowMs, maxPoints, locale = "zh") {
  const isEn = locale === "en";
  const recentPoints = downsamplePoints(series, maxPoints);
  let burnRatePerHour = null;
  let etaMinutes = null;
  let etaText = null;
  let willExhaustBeforeReset = null;

  if (series.length >= 2) {
    // Walk backward from the latest point to find the start of the continuous post-reset drop
    const sixHoursAgo = nowMs - 6 * 60 * 60 * 1000;
    const windowSeries = series.filter((pt) => pt.ts >= sixHoursAgo);
    const calcSeries = windowSeries.length >= 2 ? windowSeries : series.slice(-2);

    let peakIdx = calcSeries.length - 1;
    while (peakIdx > 0) {
      const prevPct = calcSeries[peakIdx - 1].pct;
      const curPct = calcSeries[peakIdx].pct;
      // Stop if the previous point is significantly lower (reset jump upward)
      if (prevPct < curPct - 1.0 || curPct - prevPct >= 20) {
        break;
      }
      peakIdx -= 1;
    }
    const peak = calcSeries[peakIdx];
    const latest = calcSeries[calcSeries.length - 1];
    const elapsedMs = latest.ts - peak.ts;
    const dropPct = peak.pct - latest.pct;

    if (elapsedMs >= 3 * 60 * 1000 && dropPct >= 0.2) {
      burnRatePerHour = Number((dropPct / (elapsedMs / 3_600_000)).toFixed(2));
      const currentPct = typeof quota.remainingPercent === "number" ? quota.remainingPercent : latest.pct;
      if (burnRatePerHour > 0.05 && currentPct > 0) {
        etaMinutes = Math.round((currentPct / burnRatePerHour) * 60);
        const resetMs = quota?.resetAt ? new Date(quota.resetAt).getTime() : NaN;
        const resetRemainingMin = Number.isFinite(resetMs) ? (resetMs - nowMs) / 60_000 : null;
        if (resetRemainingMin !== null && resetRemainingMin > 0 && etaMinutes > resetRemainingMin) {
          willExhaustBeforeReset = false;
          etaText = isEn ? "Won't exhaust before reset" : "重置前不会耗尽";
        } else {
          willExhaustBeforeReset = true;
          etaText = formatEtaDuration(etaMinutes, locale);
        }
      }
    }
  }

  return {
    points: recentPoints,
    burnRatePerHour,
    etaMinutes,
    etaText,
    willExhaustBeforeReset,
  };
}

function summarizeTopConversations(conversationsMap, nowMs, limit = 5) {
  if (!conversationsMap || typeof conversationsMap !== "object") return [];
  const cutoff = nowMs - RETENTION_MS;
  return Object.values(conversationsMap)
    .filter(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        typeof entry.id === "string" &&
        typeof entry.totalDropPct === "number" &&
        entry.totalDropPct > 0 &&
        (typeof entry.lastSeenAt !== "number" || entry.lastSeenAt >= cutoff),
    )
    .sort((a, b) => b.totalDropPct - a.totalDropPct)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.id,
      title: typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : "",
      estimatedDropPct: Number(entry.totalDropPct.toFixed(2)),
      byBucket:
        entry.byBucket && typeof entry.byBucket === "object"
          ? Object.fromEntries(
              Object.entries(entry.byBucket).map(([k, v]) => [k, Number(Number(v || 0).toFixed(2))]),
            )
          : {},
      samplesCount: typeof entry.samplesCount === "number" ? entry.samplesCount : 0,
      lastSeenAt: typeof entry.lastSeenAt === "number" ? entry.lastSeenAt : nowMs,
    }));
}

export function analyzeQuotaHistory(
  samples,
  currentQuotas = [],
  nowMs = Date.now(),
  locale = "zh",
  conversationsMap = null,
) {
  const validSamples = Array.isArray(samples) ? samples : [];
  const cutoff24h = nowMs - 24 * 60 * 60 * 1000;
  const cutoff7d = nowMs - RETENTION_MS;
  const buckets24h = {};
  const buckets7d = {};

  for (const quota of Array.isArray(currentQuotas) ? currentQuotas : []) {
    const id = quota?.id;
    if (!id) continue;

    const series7d = [];
    for (const sample of validSamples) {
      if (!sample || typeof sample.ts !== "number" || sample.ts < cutoff7d) continue;
      const entry = sample.buckets?.[id];
      if (!entry || typeof entry.pct !== "number") continue;
      series7d.push({ ts: sample.ts, pct: entry.pct, resetAt: entry.resetAt || null });
    }

    const series24h = series7d
      .filter((pt) => {
        if (pt.ts < cutoff24h) return false;
        if (!isSameResetCycle(pt.resetAt, quota.resetAt)) return false;
        return true;
      })
      .map(({ ts, pct }) => ({ ts, pct }));

    const points7dOnly = series7d.map(({ ts, pct }) => ({ ts, pct }));
    const res24h = analyzeSeriesForQuota(series24h, quota, nowMs, 36, locale);
    const res7d = analyzeSeriesForQuota(points7dOnly, quota, nowMs, 56, locale);
    // Keep burn rate/ETA aligned with the recent post-reset 24h series when available
    if (res24h.burnRatePerHour !== null) {
      res7d.burnRatePerHour = res24h.burnRatePerHour;
      res7d.etaMinutes = res24h.etaMinutes;
      res7d.etaText = res24h.etaText;
      res7d.willExhaustBeforeReset = res24h.willExhaustBeforeReset;
    }

    buckets24h[id] = res24h;
    buckets7d[id] = res7d;
  }

  return {
    sampleCount: validSamples.length,
    buckets: buckets24h,
    ranges: {
      "24h": buckets24h,
      "7d": buckets7d,
    },
    topConversations: summarizeTopConversations(conversationsMap, nowMs, 5),
  };
}

export function getDemoHistory(nowMs = Date.now(), locale = "zh") {
  const isEn = locale === "en";
  const step24h = 15 * 60 * 1000;
  const step7d = 8 * 60 * 60 * 1000;
  const makePoints = (vals, stepMs) =>
    vals.map((pct, i) => ({
      ts: nowMs - (vals.length - 1 - i) * stepMs,
      pct,
    }));

  const buckets24h = {
    "gemini-5h": {
      points: makePoints([96, 92, 89, 85, 81, 78], step24h),
      burnRatePerHour: 14.4,
      etaMinutes: 325,
      etaText: isEn ? "Won't exhaust before reset" : "重置前不会耗尽",
      willExhaustBeforeReset: false,
    },
    "gemini-weekly": {
      points: makePoints([95, 95, 94, 93, 93, 92], step24h),
      burnRatePerHour: 2.4,
      etaMinutes: 2300,
      etaText: isEn ? "~1d 14h left" : "约 1d 14h 后耗尽",
      willExhaustBeforeReset: true,
    },
    "3p-5h": {
      points: makePoints([68, 56, 44, 31, 19, 12], step24h),
      burnRatePerHour: 44.8,
      etaMinutes: 16,
      etaText: isEn ? "~16m left" : "约 16m 后耗尽",
      willExhaustBeforeReset: true,
    },
    "3p-weekly": {
      points: makePoints([84, 83, 82, 81, 80, 79], step24h),
      burnRatePerHour: 4.0,
      etaMinutes: 1185,
      etaText: isEn ? "~19h 45m left" : "约 19h 45m 后耗尽",
      willExhaustBeforeReset: true,
    },
  };

  const buckets7d = {
    "gemini-5h": {
      ...buckets24h["gemini-5h"],
      points: makePoints([100, 70, 42, 100, 62, 100, 78], step7d),
    },
    "gemini-weekly": {
      ...buckets24h["gemini-weekly"],
      points: makePoints([100, 99, 97, 96, 95, 94, 92], step7d),
    },
    "3p-5h": {
      ...buckets24h["3p-5h"],
      points: makePoints([100, 64, 100, 48, 82, 36, 12], step7d),
    },
    "3p-weekly": {
      ...buckets24h["3p-weekly"],
      points: makePoints([94, 91, 88, 86, 84, 81, 79], step7d),
    },
  };

  const topConversations = [
    {
      id: "demo-refactor-hud",
      title: isEn ? "Refactor floating HUD lifecycle" : "重构悬浮窗生命周期与跨平台桥接",
      estimatedDropPct: 24.5,
      byBucket: { "3p-5h": 16.5, "gemini-5h": 8.0 },
      samplesCount: 6,
      lastSeenAt: nowMs - 12 * 60_000,
    },
    {
      id: "demo-sprite-pipeline",
      title: isEn ? "Pet animation tuning & WebP export" : "桌宠动画调优与 WebP 压缩",
      estimatedDropPct: 14.2,
      byBucket: { "gemini-5h": 10.2, "gemini-weekly": 4.0 },
      samplesCount: 4,
      lastSeenAt: nowMs - 95 * 60_000,
    },
    {
      id: "demo-quota-tests",
      title: isEn ? "Add unit tests for trend analysis" : "补充历史趋势与阈值单测",
      estimatedDropPct: 7.8,
      byBucket: { "3p-5h": 5.3, "3p-weekly": 2.5 },
      samplesCount: 2,
      lastSeenAt: nowMs - 4 * 3600_000,
    },
  ];

  return {
    sampleCount: 8,
    buckets: buckets24h,
    ranges: {
      "24h": buckets24h,
      "7d": buckets7d,
    },
    topConversations,
  };
}

function withFileLockSync(filePath, fn) {
  const lockPath = `${filePath}.lock`;
  try {
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
  } catch {
    return false;
  }

  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let acquired = false;
  while (Date.now() <= deadline) {
    try {
      const fd = fsSync.openSync(lockPath, "wx");
      fsSync.closeSync(fd);
      acquired = true;
      break;
    } catch (err) {
      if (err?.code === "EEXIST") {
        try {
          const st = fsSync.statSync(lockPath);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
            fsSync.unlinkSync(lockPath);
            continue;
          }
        } catch {
          // Lock vanished; retry
        }
        sleepSyncMs(8);
      } else {
        break;
      }
    }
  }

  if (!acquired) {
    return false;
  }

  try {
    fn();
    return true;
  } finally {
    try {
      fsSync.unlinkSync(lockPath);
    } catch {
      // Ignore cleanup failures
    }
  }
}

function readCandidateSessionsFromActivity(activityFilePath, windowStartMs, windowEndMs) {
  if (!activityFilePath) return [];
  try {
    const raw = JSON.parse(fsSync.readFileSync(activityFilePath, "utf8"));
    if (!raw || typeof raw !== "object") return [];
    const byId = new Map();

    if (raw.active && typeof raw.active === "object") {
      for (const [id, ts] of Object.entries(raw.active)) {
        if (typeof ts === "number" && windowEndMs - ts < 10 * 60_000 && windowEndMs - ts >= -60_000) {
          byId.set(id, { id, title: "" });
        }
      }
    }

    if (raw.sessions && typeof raw.sessions === "object") {
      for (const [id, entry] of Object.entries(raw.sessions)) {
        if (!entry || typeof entry !== "object") continue;
        const title = typeof entry.title === "string" ? entry.title.trim() : "";
        const endedAt = typeof entry.endedAt === "number" ? entry.endedAt : null;
        const isActive = byId.has(id);
        const endedInWindow = endedAt !== null && endedAt >= windowStartMs - 5000 && endedAt <= windowEndMs + 5000;
        if (isActive || endedInWindow) {
          byId.set(id, { id, title });
        }
      }
    }

    return Array.from(byId.values());
  } catch {
    return [];
  }
}

function normalizeCandidateSessions(activeSessions) {
  if (!Array.isArray(activeSessions)) return [];
  const seen = new Map();
  for (const item of activeSessions) {
    if (typeof item === "string" && item.trim()) {
      const id = item.trim();
      if (!seen.has(id)) seen.set(id, { id, title: "" });
    } else if (item && typeof item === "object" && typeof item.id === "string" && item.id.trim()) {
      const id = item.id.trim();
      const title = typeof item.title === "string" ? item.title.trim() : "";
      seen.set(id, { id, title });
    }
  }
  return Array.from(seen.values());
}

export function createHistoryStore(options = {}) {
  const nowFn = options.nowFn || (() => Date.now());
  const filePath = options.filePath ? path.resolve(options.filePath) : null;
  const activityFilePath = options.activityFilePath ? path.resolve(options.activityFilePath) : null;

  function loadStore() {
    if (!filePath) return { version: 1, samples: [], conversations: {} };
    try {
      const parsed = JSON.parse(fsSync.readFileSync(filePath, "utf8"));
      if (parsed && Array.isArray(parsed.samples)) {
        const conversations =
          parsed.conversations && typeof parsed.conversations === "object" && !Array.isArray(parsed.conversations)
            ? parsed.conversations
            : {};
        return { version: 1, samples: parsed.samples, conversations };
      }
    } catch {
      // Missing or invalid store resets cleanly
    }
    return { version: 1, samples: [], conversations: {} };
  }

  function saveStore(store) {
    if (!filePath) return;
    try {
      fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
      const content = `${JSON.stringify(store)}\n`;
      const tmp = `${filePath}.${process.pid}.tmp`;
      fsSync.writeFileSync(tmp, content, { mode: 0o600 });
      try {
        fsSync.renameSync(tmp, filePath);
      } catch {
        fsSync.writeFileSync(filePath, content, { mode: 0o600 });
        try {
          fsSync.unlinkSync(tmp);
        } catch {
          // Ignore cleanup errors
        }
      }
    } catch {
      // Ignore transient disk write errors
    }
  }

  function pruneConversations(rawConversations, now) {
    const out = {};
    const entries = Object.entries(rawConversations || {}).filter(([, entry]) => {
      if (!entry || typeof entry !== "object") return false;
      const lastSeen = typeof entry.lastSeenAt === "number" ? entry.lastSeenAt : 0;
      return lastSeen > 0 && now - lastSeen <= RETENTION_MS && now - lastSeen >= -60_000;
    });
    entries.sort((a, b) => (b[1]?.lastSeenAt || 0) - (a[1]?.lastSeenAt || 0));
    for (const [k, v] of entries.slice(0, MAX_CONVERSATIONS)) {
      out[k] = {
        id: k,
        title: typeof v.title === "string" ? v.title : "",
        totalDropPct: Number(Number(v.totalDropPct || 0).toFixed(2)),
        byBucket: v.byBucket && typeof v.byBucket === "object" ? { ...v.byBucket } : {},
        samplesCount: typeof v.samplesCount === "number" ? v.samplesCount : 0,
        lastSeenAt: v.lastSeenAt,
      };
    }
    return out;
  }

  function recordSnapshot(snapshot, { activeSessions } = {}) {
    if (!filePath || !snapshot || snapshot.status !== "ok" || snapshot.isDemo) return false;
    if (!Array.isArray(snapshot.quotas) || snapshot.quotas.length === 0) return false;

    return withFileLockSync(filePath, () => {
      const now = nowFn();
      const store = loadStore();
      const pruned = store.samples.filter(
        (s) => s && typeof s.ts === "number" && now - s.ts <= RETENTION_MS && now - s.ts >= -60_000,
      );
      const conversations = pruneConversations(store.conversations, now);

      const nextBuckets = {};
      for (const q of snapshot.quotas) {
        if (q?.id && typeof q.remainingPercent === "number") {
          nextBuckets[q.id] = {
            pct: q.remainingPercent,
            resetAt: q.resetAt || null,
          };
        }
      }
      if (Object.keys(nextBuckets).length === 0) return;

      const last = pruned[pruned.length - 1];
      if (last && now - last.ts < MIN_RECORD_INTERVAL_MS) {
        let maxDelta = 0;
        for (const [id, cur] of Object.entries(nextBuckets)) {
          const prevPct = last.buckets?.[id]?.pct;
          if (typeof prevPct === "number") {
            maxDelta = Math.max(maxDelta, Math.abs(cur.pct - prevPct));
          } else {
            maxDelta = Math.max(maxDelta, 1);
          }
        }
        if (maxDelta < 0.5) return;
      }

      // Attribute quota drops evenly across active/recently-ended conversations
      if (last && last.buckets && typeof last.buckets === "object") {
        const drops = [];
        for (const [bucketId, cur] of Object.entries(nextBuckets)) {
          const prevEntry = last.buckets[bucketId];
          if (!prevEntry || typeof prevEntry.pct !== "number") continue;
          if (!isSameResetCycle(prevEntry.resetAt, cur.resetAt)) continue;
          const drop = prevEntry.pct - cur.pct;
          if (drop >= 0.5) {
            drops.push({ bucketId, drop });
          }
        }

        if (drops.length > 0) {
          const candidates =
            activeSessions !== undefined
              ? normalizeCandidateSessions(activeSessions)
              : readCandidateSessionsFromActivity(activityFilePath, last.ts, now);

          if (candidates.length > 0) {
            const shareFactor = 1 / candidates.length;
            for (const cand of candidates) {
              const prevConv = conversations[cand.id] || {
                id: cand.id,
                title: cand.title || "",
                totalDropPct: 0,
                byBucket: {},
                samplesCount: 0,
                lastSeenAt: now,
              };
              let addedTotal = 0;
              const nextByBucket = { ...(prevConv.byBucket || {}) };
              for (const { bucketId, drop } of drops) {
                const share = Number((drop * shareFactor).toFixed(2));
                if (share <= 0) continue;
                addedTotal += share;
                nextByBucket[bucketId] = Number(((Number(nextByBucket[bucketId]) || 0) + share).toFixed(2));
              }
              conversations[cand.id] = {
                id: cand.id,
                title: cand.title || prevConv.title || "",
                totalDropPct: Number((Number(prevConv.totalDropPct || 0) + addedTotal).toFixed(2)),
                byBucket: nextByBucket,
                samplesCount: (Number(prevConv.samplesCount) || 0) + 1,
                lastSeenAt: now,
              };
            }
          }
        }
      }

      pruned.push({ ts: now, buckets: nextBuckets });
      const bounded = pruned.slice(-MAX_SAMPLES);
      saveStore({ version: 1, samples: bounded, conversations: pruneConversations(conversations, now) });
    });
  }

  function getTrendSummary(currentQuotas = [], { locale = "zh" } = {}) {
    const store = loadStore();
    return analyzeQuotaHistory(store.samples, currentQuotas, nowFn(), locale, store.conversations);
  }

  return {
    recordSnapshot,
    getTrendSummary,
    getFilePath: () => filePath,
  };
}
