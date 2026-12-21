export const DEFAULT_LOW_THRESHOLD = 15;
export const ALLOWED_LOW_THRESHOLDS = [10, 15, 20];

export const SLOT_DEFAULTS = [
  { key: "g5h", label: "G 5h" },
  { key: "gw", label: "G 周" },
  { key: "c5h", label: "C 5h" },
  { key: "cw", label: "C 周" },
];

export const SLOT_DEFAULTS_EN = [
  { key: "g5h", label: "G 5h" },
  { key: "gw", label: "G Wk" },
  { key: "c5h", label: "C 5h" },
  { key: "cw", label: "C Wk" },
];

export function getSlotDefaults(locale = "zh") {
  return locale === "en" ? SLOT_DEFAULTS_EN : SLOT_DEFAULTS;
}

export function normalizeLowThreshold(val) {
  const num = Number(val);
  if (ALLOWED_LOW_THRESHOLDS.includes(num)) return num;
  return DEFAULT_LOW_THRESHOLD;
}

export function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

export function formatCompactReset(resetAt, pct, nowMs = Date.now(), locale = "zh") {
  const isEn = locale === "en";
  if (!resetAt) {
    if (pct === 100) return isEn ? "Full" : "满额";
    return isEn ? "Reset N/A" : "重置未知";
  }
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) return String(resetAt);
  const diffMs = target.getTime() - nowMs;
  if (diffMs <= 0) return isEn ? "Resetting" : "即将重置";
  const mins = Math.floor(diffMs / 60000);
  const days = Math.floor(mins / (24 * 60));
  const hours = Math.floor((mins % (24 * 60)) / 60);
  const remMins = mins % 60;
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${remMins}m`;
  return `${remMins}m`;
}

export function formatDeadCountdown(resetAt, nowMs = Date.now(), locale = "zh") {
  const isEn = locale === "en";
  if (!resetAt) return isEn ? "Waiting for reset" : "等待额度重置";
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) return isEn ? "Waiting for reset" : "等待额度重置";
  const diffSec = Math.floor((target.getTime() - nowMs) / 1000);
  if (diffSec <= 0) return isEn ? "Resetting soon" : "即将重置";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) {
    return isEn
      ? `Resets in ${days}d${pad2(hours)}h${pad2(mins)}m${pad2(secs)}s`
      : `${days}d${pad2(hours)}h${pad2(mins)}m${pad2(secs)}s 后重置`;
  }
  if (hours > 0) {
    return isEn
      ? `Resets in ${hours}h${pad2(mins)}m${pad2(secs)}s`
      : `${hours}h${pad2(mins)}m${pad2(secs)}s 后重置`;
  }
  if (mins > 0) {
    return isEn
      ? `Resets in ${mins}m${pad2(secs)}s`
      : `${mins}m${pad2(secs)}s 后重置`;
  }
  return isEn ? `Resets in ${secs}s` : `${secs}s 后重置`;
}

function deriveShortLabel(item, fallbackLabel, locale = "zh") {
  if (!item || typeof item !== "object") return fallbackLabel;
  const group = String(item.group || item.id || "").trim();
  const win = String(item.window || item.bucketName || "").trim();
  const gShort = /gemini/i.test(group)
    ? "G"
    : /claude|gpt|partner|3p/i.test(group)
      ? "C"
      : group.slice(0, 6) || fallbackLabel;
  const wShort = /5h|five\s*hour/i.test(win)
    ? "5h"
    : /week/i.test(win)
      ? locale === "en" ? "Wk" : "周"
      : win.slice(0, 4);
  const combined = wShort ? `${gShort} ${wShort}` : gShort;
  return combined.slice(0, 12);
}

export function mapBucketsToFourGauges(
  quotas,
  slotDefaults = SLOT_DEFAULTS,
  customSlots = null,
  locale = "zh",
) {
  const list = Array.isArray(quotas) ? quotas : [];
  const defaults = Array.isArray(slotDefaults) && slotDefaults.length === 4 ? slotDefaults : getSlotDefaults(locale);
  const hasCustom = Array.isArray(customSlots) && customSlots.length === 4;
  const assignedIds = new Set();

  const mapped = defaults.map((def, idx) => ({
    ...def,
    label:
      hasCustom && typeof customSlots[idx]?.label === "string" && customSlots[idx].label.trim()
        ? customSlots[idx].label.trim().slice(0, 12)
        : def.label,
    item: null,
    isCustom: false,
  }));

  // 1. Honor explicit custom slot bindings first
  if (hasCustom) {
    for (let i = 0; i < 4; i += 1) {
      const cfg = customSlots[i];
      const targetId = typeof cfg?.bucketId === "string" ? cfg.bucketId.trim() : "";
      if (!targetId || targetId === "auto") continue;
      const found = list.find((q) => q && q.id === targetId);
      if (found) {
        mapped[i].item = found;
        mapped[i].isCustom = true;
        if (found.id) assignedIds.add(found.id);
        if (!cfg.label || !cfg.label.trim()) {
          mapped[i].label = deriveShortLabel(found, defaults[i].label, locale);
        }
      }
    }
  }

  // 2. Smart default match for remaining slots
  const rules = [
    { id: "gemini-5h", groupRe: /gemini/i, winRe: /5h|five\s*hour/i },
    { id: "gemini-weekly", groupRe: /gemini/i, winRe: /week/i },
    { id: "3p-5h", groupRe: /claude|gpt|partner|3p/i, winRe: /5h|five\s*hour/i },
    { id: "3p-weekly", groupRe: /claude|gpt|partner|3p/i, winRe: /week/i },
  ];

  for (let i = 0; i < 4; i += 1) {
    if (mapped[i].item || mapped[i].isCustom) continue;
    const rule = rules[i];
    const pick =
      list.find((q) => q && q.id === rule.id && !assignedIds.has(q.id)) ||
      list.find(
        (q) =>
          q &&
          (!q.id || !assignedIds.has(q.id)) &&
          rule.groupRe.test(String(q.group || "")) &&
          rule.winRe.test(String(q.window || q.bucketName || "")),
      ) ||
      null;
    if (pick) {
      mapped[i].item = pick;
      if (pick.id) assignedIds.add(pick.id);
    }
  }

  // 3. Auto-fill any empty slots with unassigned new model groups
  const leftovers = list.filter((q) => q && (!q.id || !assignedIds.has(q.id)));
  let leftoverIdx = 0;
  for (let i = 0; i < 4 && leftoverIdx < leftovers.length; i += 1) {
    if (mapped[i].item) continue;
    const hasExplicitCustomLabel =
      hasCustom && typeof customSlots[i]?.label === "string" && customSlots[i].label.trim();
    const item = leftovers[leftoverIdx++];
    mapped[i].item = item;
    if (item.id) assignedIds.add(item.id);
    if (!hasExplicitCustomLabel) {
      mapped[i].label = deriveShortLabel(item, defaults[i].label, locale);
    }
  }

  return mapped.map(({ isCustom, ...rest }) => rest);
}

export function evaluateQuotaVisualState(slots, lowThreshold = DEFAULT_LOW_THRESHOLD) {
  const threshold = normalizeLowThreshold(lowThreshold);
  const safeSlots = Array.isArray(slots) ? slots : [];
  const alertFlags = safeSlots.map((slot) => {
    const pct = slot?.item?.remainingPercent;
    return typeof pct === "number" && pct <= threshold;
  });

  const findSlotBy = (regex, fallbackIdx) =>
    safeSlots.find((s) => regex.test(String(s?.item?.id || ""))) || safeSlots[fallbackIdx] || null;

  const g5hItem = findSlotBy(/^gemini-5h$/i, 0)?.item || null;
  const gwItem = findSlotBy(/^gemini-weekly$/i, 1)?.item || null;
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
  slotDefaults = null,
  customSlots = null,
  locale = "zh",
) {
  const threshold = normalizeLowThreshold(lowThreshold);
  const defaults = slotDefaults || getSlotDefaults(locale);
  const quotas = Array.isArray(nextSnap?.quotas) ? nextSnap.quotas : [];
  const isHealthy = Boolean(nextSnap && (nextSnap.status === "ok" || nextSnap.isDemo) && quotas.length > 0);

  if (isHealthy) {
    const slots = mapBucketsToFourGauges(quotas, defaults, customSlots, locale);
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
      lastErrorMessage: nextSnap?.message || (locale === "en" ? "Fetch failed" : "查询失败"),
      ...evalState,
    };
  }

  const slots = mapBucketsToFourGauges([], defaults, customSlots, locale);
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
  {
    isStale = false,
    lastGoodCheckedAt = null,
    lastErrorMessage = "",
    credits = null,
    nowMs = Date.now(),
    locale = "zh",
  } = {},
) {
  const isEn = locale === "en";
  if (!slot) return "";
  const parts = [];
  if (slot.item && typeof slot.item.remainingPercent === "number") {
    const resetTxt = formatCompactReset(slot.item.resetAt, slot.item.remainingPercent, nowMs, locale);
    parts.push(`${slot.label} · ${slot.item.remainingPercent}% · ${resetTxt}`);
  } else {
    parts.push(`${slot.label} · ${isEn ? "No data" : "暂无数据"}`);
  }

  const creditsTxt = formatCreditsCompact(credits);
  if (creditsTxt) {
    parts.push(creditsTxt);
  }

  if (isStale) {
    const hhmm = formatClockHHMM(lastGoodCheckedAt);
    const errSuffix = isEn
      ? /超时|timeout/i.test(String(lastErrorMessage || "")) ? "Stale" : "Fetch failed"
      : lastErrorMessage && !String(lastErrorMessage).includes("超时") ? "查询失败" : "数据过期";
    parts.push(hhmm ? `${errSuffix}(${hhmm})` : errSuffix);
  }

  return parts.join(" · ");
}

if (typeof globalThis !== "undefined") {
  globalThis.__HUD_CORE = {
    DEFAULT_LOW_THRESHOLD,
    ALLOWED_LOW_THRESHOLDS,
    SLOT_DEFAULTS,
    SLOT_DEFAULTS_EN,
    getSlotDefaults,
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
