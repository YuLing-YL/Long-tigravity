import fsSync from "node:fs";
import path from "node:path";

const MAX_SAMPLES = 2000;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_RECORD_INTERVAL_MS = 120 * 1000;
const LOCK_STALE_MS = 5000;
const LOCK_TIMEOUT_MS = 180;

export function formatEtaDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "即将耗尽";
  const rounded = Math.max(1, Math.round(minutes));
  const days = Math.floor(rounded / (24 * 60));
  const hours = Math.floor((rounded % (24 * 60)) / 60);
  const mins = rounded % 60;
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

function analyzeSeriesForQuota(series, quota, nowMs, maxPoints) {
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
    while (peakIdx > 0 && calcSeries[peakIdx - 1].pct >= calcSeries[peakIdx].pct - 1.0) {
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
          etaText = "重置前不会耗尽";
        } else {
          willExhaustBeforeReset = true;
          etaText = formatEtaDuration(etaMinutes);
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

export function analyzeQuotaHistory(samples, currentQuotas = [], nowMs = Date.now()) {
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
        if (quota.resetAt && pt.resetAt && pt.resetAt !== quota.resetAt) return false;
        return true;
      })
      .map(({ ts, pct }) => ({ ts, pct }));

    const points7dOnly = series7d.map(({ ts, pct }) => ({ ts, pct }));
    const res24h = analyzeSeriesForQuota(series24h, quota, nowMs, 36);
    const res7d = analyzeSeriesForQuota(points7dOnly, quota, nowMs, 56);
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
  };
}

export function getDemoHistory(nowMs = Date.now()) {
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
      etaText: "重置前不会耗尽",
      willExhaustBeforeReset: false,
    },
    "gemini-weekly": {
      points: makePoints([95, 95, 94, 93, 93, 92], step24h),
      burnRatePerHour: 2.4,
      etaMinutes: 2300,
      etaText: "约 1d 14h 后耗尽",
      willExhaustBeforeReset: true,
    },
    "3p-5h": {
      points: makePoints([68, 56, 44, 31, 19, 12], step24h),
      burnRatePerHour: 44.8,
      etaMinutes: 16,
      etaText: "约 16m 后耗尽",
      willExhaustBeforeReset: true,
    },
    "3p-weekly": {
      points: makePoints([84, 83, 82, 81, 80, 79], step24h),
      burnRatePerHour: 4.0,
      etaMinutes: 1185,
      etaText: "约 19h 45m 后耗尽",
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

  return {
    sampleCount: 8,
    buckets: buckets24h,
    ranges: {
      "24h": buckets24h,
      "7d": buckets7d,
    },
  };
}

function withFileLockSync(filePath, fn) {
  const lockPath = `${filePath}.lock`;
  try {
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
  } catch {
    return fn();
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
        const waitUntil = Date.now() + 8;
        while (Date.now() < waitUntil) {
          // Short spin to serialize concurrent local writes
        }
      } else {
        break;
      }
    }
  }

  try {
    return fn();
  } finally {
    if (acquired) {
      try {
        fsSync.unlinkSync(lockPath);
      } catch {
        // Ignore cleanup failures
      }
    }
  }
}

export function createHistoryStore(options = {}) {
  const nowFn = options.nowFn || (() => Date.now());
  const filePath = options.filePath ? path.resolve(options.filePath) : null;

  function loadStore() {
    if (!filePath) return { version: 1, samples: [] };
    try {
      const parsed = JSON.parse(fsSync.readFileSync(filePath, "utf8"));
      if (parsed && Array.isArray(parsed.samples)) {
        return { version: 1, samples: parsed.samples };
      }
    } catch {
      // Missing or invalid store resets cleanly
    }
    return { version: 1, samples: [] };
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

  function recordSnapshot(snapshot) {
    if (!filePath || !snapshot || snapshot.status !== "ok" || snapshot.isDemo) return;
    if (!Array.isArray(snapshot.quotas) || snapshot.quotas.length === 0) return;

    withFileLockSync(filePath, () => {
      const now = nowFn();
      const store = loadStore();
      const pruned = store.samples.filter(
        (s) => s && typeof s.ts === "number" && now - s.ts <= RETENTION_MS && now - s.ts >= -60_000,
      );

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

      pruned.push({ ts: now, buckets: nextBuckets });
      const bounded = pruned.slice(-MAX_SAMPLES);
      saveStore({ version: 1, samples: bounded });
    });
  }

  function getTrendSummary(currentQuotas = []) {
    const store = loadStore();
    return analyzeQuotaHistory(store.samples, currentQuotas, nowFn());
  }

  return {
    recordSnapshot,
    getTrendSummary,
    getFilePath: () => filePath,
  };
}
