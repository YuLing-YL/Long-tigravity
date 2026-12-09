import fsSync from "node:fs";
import path from "node:path";

const MAX_SAMPLES = 500;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_RECORD_INTERVAL_MS = 120 * 1000;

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

export function analyzeQuotaHistory(samples, currentQuotas = [], nowMs = Date.now()) {
  const validSamples = Array.isArray(samples) ? samples : [];
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  const bucketsOut = {};

  for (const quota of Array.isArray(currentQuotas) ? currentQuotas : []) {
    const id = quota?.id;
    if (!id) continue;

    const series = [];
    for (const sample of validSamples) {
      if (!sample || typeof sample.ts !== "number" || sample.ts < cutoffMs) continue;
      const entry = sample.buckets?.[id];
      if (!entry || typeof entry.pct !== "number") continue;
      if (quota.resetAt && entry.resetAt && entry.resetAt !== quota.resetAt) continue;
      series.push({ ts: sample.ts, pct: entry.pct });
    }

    const recentPoints = series.slice(-24);
    let burnRatePerHour = null;
    let etaMinutes = null;
    let etaText = null;

    if (series.length >= 2) {
      // Measure consumption across the longest continuous non-reset drop inside the last 6 hours
      const sixHoursAgo = nowMs - 6 * 60 * 60 * 1000;
      const windowSeries = series.filter((pt) => pt.ts >= sixHoursAgo);
      const calcSeries = windowSeries.length >= 2 ? windowSeries : series.slice(-2);

      let peak = calcSeries[0];
      for (const pt of calcSeries) {
        if (pt.pct > peak.pct + 1.0) {
          // Reset jump detected — anchor burn calculation after the reset
          peak = pt;
        }
      }

      const latest = calcSeries[calcSeries.length - 1];
      const elapsedMs = latest.ts - peak.ts;
      const dropPct = peak.pct - latest.pct;

      if (elapsedMs >= 3 * 60 * 1000 && dropPct >= 0.2) {
        burnRatePerHour = Number((dropPct / (elapsedMs / 3_600_000)).toFixed(2));
        const currentPct = typeof quota.remainingPercent === "number" ? quota.remainingPercent : latest.pct;
        if (burnRatePerHour > 0.05 && currentPct > 0) {
          etaMinutes = Math.round((currentPct / burnRatePerHour) * 60);
          etaText = formatEtaDuration(etaMinutes);
        }
      }
    }

    bucketsOut[id] = {
      points: recentPoints,
      burnRatePerHour,
      etaMinutes,
      etaText,
    };
  }

  return {
    sampleCount: validSamples.length,
    buckets: bucketsOut,
  };
}

export function getDemoHistory(nowMs = Date.now()) {
  const stepMs = 15 * 60 * 1000;
  const makePoints = (vals) =>
    vals.map((pct, i) => ({
      ts: nowMs - (vals.length - 1 - i) * stepMs,
      pct,
    }));

  return {
    sampleCount: 8,
    buckets: {
      "gemini-5h": {
        points: makePoints([96, 92, 89, 85, 81, 78]),
        burnRatePerHour: 14.4,
        etaMinutes: 325,
        etaText: "约 5h 25m 后耗尽",
      },
      "gemini-weekly": {
        points: makePoints([95, 95, 94, 93, 93, 92]),
        burnRatePerHour: 2.4,
        etaMinutes: 2300,
        etaText: "约 1d 14h 后耗尽",
      },
      "3p-5h": {
        points: makePoints([68, 56, 44, 31, 19, 12]),
        burnRatePerHour: 44.8,
        etaMinutes: 16,
        etaText: "约 16m 后耗尽",
      },
      "3p-weekly": {
        points: makePoints([84, 83, 82, 81, 80, 79]),
        burnRatePerHour: 4.0,
        etaMinutes: 1185,
        etaText: "约 19h 45m 后耗尽",
      },
    },
  };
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
