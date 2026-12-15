export const DEFAULT_LOW_THRESHOLD = 15;
export const ALLOWED_LOW_THRESHOLDS = [10, 15, 20];

export const SLOT_DEFAULTS = [
  { key: "g5h", label: "G 5h" },
  { key: "gw", label: "G 周" },
  { key: "c5h", label: "C 5h" },
  { key: "cw", label: "C 周" },
];

export function normalizeLowThreshold(val) {
  const num = Number(val);
  if (ALLOWED_LOW_THRESHOLDS.includes(num)) return num;
  return DEFAULT_LOW_THRESHOLD;
}

export function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

export function formatCompactReset(resetAt, pct, nowMs = Date.now()) {
  if (!resetAt) {
    return pct === 100 ? "满额" : "重置未知";
  }
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) return String(resetAt);
  const diffMs = target.getTime() - nowMs;
  if (diffMs <= 0) return "即将重置";
  const mins = Math.floor(diffMs / 60000);
  const days = Math.floor(mins / (24 * 60));
  const hours = Math.floor((mins % (24 * 60)) / 60);
  const remMins = mins % 60;
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${remMins}m`;
  return `${remMins}m`;
}

export function formatDeadCountdown(resetAt, nowMs = Date.now()) {
  if (!resetAt) return "等待额度重置";
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) return "等待额度重置";
  const diffSec = Math.floor((target.getTime() - nowMs) / 1000);
  if (diffSec <= 0) return "即将重置";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d${pad2(hours)}h${pad2(mins)}m${pad2(secs)}s 后重置`;
  if (hours > 0) return `${hours}h${pad2(mins)}m${pad2(secs)}s 后重置`;
  if (mins > 0) return `${mins}m${pad2(secs)}s 后重置`;
  return `${secs}s 后重置`;
}

export function mapBucketsToFourGauges(quotas, slotDefaults = SLOT_DEFAULTS) {
  const list = Array.isArray(quotas) ? quotas : [];
  const pick = (idMatch, groupRegex, windowRegex) =>
    list.find((q) => q.id === idMatch) ||
    list.find(
      (q) =>
        groupRegex.test(String(q.group || "")) &&
        windowRegex.test(String(q.window || q.bucketName || "")),
    ) ||
    null;

  const mapped = [
    { ...slotDefaults[0], item: pick("gemini-5h", /gemini/i, /5h|five\s*hour/i) },
    { ...slotDefaults[1], item: pick("gemini-weekly", /gemini/i, /week/i) },
    { ...slotDefaults[2], item: pick("3p-5h", /claude|gpt|partner|3p/i, /5h|five\s*hour/i) },
    { ...slotDefaults[3], item: pick("3p-weekly", /claude|gpt|partner|3p/i, /week/i) },
  ];

  if (mapped.every((s) => !s.item) && list.length > 0) {
    for (let i = 0; i < 4 && i < list.length; i += 1) {
      mapped[i].item = list[i];
    }
  }
  return mapped;
}

export function evaluateQuotaVisualState(slots, lowThreshold = DEFAULT_LOW_THRESHOLD) {
  const threshold = normalizeLowThreshold(lowThreshold);
  const safeSlots = Array.isArray(slots) ? slots : [];
  const alertFlags = safeSlots.map((slot) => {
    const pct = slot?.item?.remainingPercent;
    return typeof pct === "number" && pct <= threshold;
  });

  const g5hItem = safeSlots[0]?.item || null;
  const gwItem = safeSlots[1]?.item || null;
  const g5hPct = typeof g5hItem?.remainingPercent === "number" ? g5hItem.remainingPercent : null;
  const gwPct = typeof gwItem?.remainingPercent === "number" ? gwItem.remainingPercent : null;

  const isQuotaWeak =
    (g5hPct !== null && g5hPct <= threshold) ||
    (gwPct !== null && gwPct <= threshold);

  const gwZero = gwPct !== null && gwPct <= 0;
  const g5hZero = g5hPct !== null && g5hPct <= 0;
  const isQuotaDead = Boolean(gwZero || g5hZero);
  const deadResetAt = gwZero ? (gwItem.resetAt || null) : g5hZero ? (g5hItem.resetAt || null) : null;

  return {
    threshold,
    alertFlags,
    isQuotaWeak,
    isQuotaDead,
    deadResetAt,
  };
}

export function mergeSnapshotWithFallback(
  prevState,
  nextSnap,
  lowThreshold = DEFAULT_LOW_THRESHOLD,
  slotDefaults = SLOT_DEFAULTS,
) {
  const threshold = normalizeLowThreshold(lowThreshold);
  const quotas = Array.isArray(nextSnap?.quotas) ? nextSnap.quotas : [];
  const isHealthy = Boolean(nextSnap && (nextSnap.status === "ok" || nextSnap.isDemo) && quotas.length > 0);

  if (isHealthy) {
    const slots = mapBucketsToFourGauges(quotas, slotDefaults);
    const evalState = evaluateQuotaVisualState(slots, threshold);
    return {
      snapshot: nextSnap,
      slots,
      hasValidSnapshot: true,
      isStale: false,
      lastGoodCheckedAt: nextSnap.checkedAt || new Date().toISOString(),
      lastGoodCredits: nextSnap.credits || null,
      lastErrorMessage: "",
      ...evalState,
    };
  }

  if (prevState?.hasValidSnapshot && Array.isArray(prevState.slots) && prevState.slots.length === 4) {
    const evalState = evaluateQuotaVisualState(prevState.slots, threshold);
    return {
      snapshot: prevState.snapshot,
      slots: prevState.slots,
      hasValidSnapshot: true,
      isStale: true,
      lastGoodCheckedAt: prevState.lastGoodCheckedAt || null,
      lastGoodCredits: prevState.lastGoodCredits || null,
      lastErrorMessage: nextSnap?.message || "查询失败",
      ...evalState,
    };
  }

  const slots = mapBucketsToFourGauges([], slotDefaults);
  const evalState = evaluateQuotaVisualState(slots, threshold);
  return {
    snapshot: nextSnap || { status: "error", quotas: [] },
    slots,
    hasValidSnapshot: false,
    isStale: false,
    lastGoodCheckedAt: null,
    lastGoodCredits: null,
    lastErrorMessage: nextSnap?.message || "",
    ...evalState,
  };
}

export function formatCreditsCompact(credits) {
  if (!credits || typeof credits.remaining !== "number") return "";
  if (typeof credits.total === "number") {
    return `Credits ${credits.remaining}/${credits.total}`;
  }
  return `Credits ${credits.remaining}`;
}

function formatClockHHMM(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatGaugeTooltip(
  slot,
  { isStale = false, lastGoodCheckedAt = null, lastErrorMessage = "", credits = null, nowMs = Date.now() } = {},
) {
  if (!slot) return "";
  const parts = [];
  if (slot.item && typeof slot.item.remainingPercent === "number") {
    const resetTxt = formatCompactReset(slot.item.resetAt, slot.item.remainingPercent, nowMs);
    parts.push(`${slot.label} · ${slot.item.remainingPercent}% · ${resetTxt}`);
  } else {
    parts.push(`${slot.label} · 暂无数据`);
  }

  const creditsTxt = formatCreditsCompact(credits);
  if (creditsTxt) {
    parts.push(creditsTxt);
  }

  if (isStale) {
    const hhmm = formatClockHHMM(lastGoodCheckedAt);
    const errSuffix = lastErrorMessage && !lastErrorMessage.includes("超时") ? "查询失败" : "数据过期";
    parts.push(hhmm ? `${errSuffix}(${hhmm})` : errSuffix);
  }

  return parts.join(" · ");
}

if (typeof globalThis !== "undefined") {
  globalThis.__HUD_CORE = {
    DEFAULT_LOW_THRESHOLD,
    ALLOWED_LOW_THRESHOLDS,
    SLOT_DEFAULTS,
    normalizeLowThreshold,
    pad2,
    formatCompactReset,
    formatDeadCountdown,
    mapBucketsToFourGauges,
    evaluateQuotaVisualState,
    mergeSnapshotWithFallback,
    formatCreditsCompact,
    formatGaugeTooltip,
  };
}
