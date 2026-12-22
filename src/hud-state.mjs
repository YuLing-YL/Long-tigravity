import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export const ALLOWED_LOW_THRESHOLDS = [10, 15, 20];
export const ALLOWED_DISPLAY_MODES = ["pet", "both", "tray"];
export const ALLOWED_LOCALES = ["auto", "zh", "en"];
export const ALLOWED_PET_SKINS = ["yellow", "gemini"];

export const DEFAULT_HUD_PREFERENCES = {
  desiredOpen: false,
  lowThreshold: 15,
  displayMode: "pet",
  locale: "auto",
  petSkin: "yellow",
  gaugeSlots: null,
};

export function normalizeLowThreshold(val) {
  const num = Number(val);
  if (ALLOWED_LOW_THRESHOLDS.includes(num)) return num;
  return DEFAULT_HUD_PREFERENCES.lowThreshold;
}

export function normalizeDisplayMode(val) {
  if (typeof val === "string") {
    const trimmed = val.trim().toLowerCase();
    if (ALLOWED_DISPLAY_MODES.includes(trimmed)) return trimmed;
  }
  return DEFAULT_HUD_PREFERENCES.displayMode;
}

export function normalizeLocale(val) {
  if (typeof val === "string") {
    const trimmed = val.trim().toLowerCase();
    if (ALLOWED_LOCALES.includes(trimmed)) return trimmed;
    if (trimmed.startsWith("zh")) return "zh";
    if (trimmed.startsWith("en")) return "en";
  }
  return DEFAULT_HUD_PREFERENCES.locale;
}

export function resolveEffectiveLocale(localePref, env = process.env) {
  const normalized = normalizeLocale(localePref);
  if (normalized === "zh" || normalized === "en") return normalized;

  const envLocale = String(env?.LC_ALL || env?.LC_MESSAGES || env?.LANG || "").trim().toLowerCase();
  if (envLocale.startsWith("zh")) return "zh";
  if (envLocale.startsWith("en")) return "en";

  try {
    const intlLocale = String(Intl.DateTimeFormat().resolvedOptions().locale || "").toLowerCase();
    if (intlLocale.startsWith("zh")) return "zh";
  } catch {
    // Fallback to English if Intl locale lookup fails
  }
  return "en";
}

export function normalizePetSkin(val) {
  if (typeof val === "string") {
    const trimmed = val.trim().toLowerCase();
    if (ALLOWED_PET_SKINS.includes(trimmed)) return trimmed;
  }
  return DEFAULT_HUD_PREFERENCES.petSkin;
}

export function normalizeGaugeSlots(slots) {
  if (!Array.isArray(slots) || slots.length !== 4) return null;
  const normalized = slots.map((entry) => {
    if (!entry || typeof entry !== "object") {
      return { bucketId: "auto", label: "" };
    }
    const rawId = typeof entry.bucketId === "string" ? entry.bucketId.trim() : "";
    const bucketId = rawId && rawId !== "auto" ? rawId : "auto";
    const rawLabel = typeof entry.label === "string" ? entry.label.trim() : "";
    const label = rawLabel.slice(0, 12);
    return { bucketId, label };
  });
  return normalized;
}

function normalizeHudState(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    ...obj,
    desiredOpen: obj.desiredOpen === true,
    lowThreshold: normalizeLowThreshold(obj.lowThreshold),
    displayMode: normalizeDisplayMode(obj.displayMode),
    locale: normalizeLocale(obj.locale),
    petSkin: normalizePetSkin(obj.petSkin),
    gaugeSlots: normalizeGaugeSlots(obj.gaugeSlots),
  };
}

function writeAtomicSync(targetPath, content) {
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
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
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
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

export function readHudStateSync(stateFile) {
  if (!stateFile) return normalizeHudState(DEFAULT_HUD_PREFERENCES);
  try {
    const raw = fsSync.readFileSync(stateFile, "utf8");
    return normalizeHudState(JSON.parse(raw));
  } catch {
    return normalizeHudState(DEFAULT_HUD_PREFERENCES);
  }
}

function applyHudStatePatch(prevObj, patch = {}) {
  const base = prevObj && typeof prevObj === "object" && !Array.isArray(prevObj) ? { ...prevObj } : {};
  const next = { ...base };

  if (patch.desiredOpen !== undefined) {
    next.desiredOpen = Boolean(patch.desiredOpen);
  }
  if (patch.lowThreshold !== undefined) {
    next.lowThreshold = normalizeLowThreshold(patch.lowThreshold);
  }
  if (patch.displayMode !== undefined) {
    next.displayMode = normalizeDisplayMode(patch.displayMode);
  }
  if (patch.locale !== undefined) {
    next.locale = normalizeLocale(patch.locale);
  }
  if (patch.petSkin !== undefined) {
    next.petSkin = normalizePetSkin(patch.petSkin);
  }
  if (patch.gaugeSlots !== undefined) {
    next.gaugeSlots = patch.gaugeSlots === null ? null : normalizeGaugeSlots(patch.gaugeSlots);
  }

  const normalized = normalizeHudState(next);
  normalized.updatedAt = new Date().toISOString();
  return normalized;
}

export function mergeHudStateSync(stateFile, patch = {}) {
  if (!stateFile) return applyHudStatePatch(DEFAULT_HUD_PREFERENCES, patch);
  let prev = {};
  try {
    const parsed = JSON.parse(fsSync.readFileSync(stateFile, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      prev = parsed;
    }
  } catch {
    prev = {};
  }
  const next = applyHudStatePatch(prev, patch);
  try {
    fsSync.mkdirSync(path.dirname(stateFile), { recursive: true });
    writeAtomicSync(stateFile, `${JSON.stringify(next, null, 2)}\n`);
  } catch {
    // Best-effort state persistence
  }
  return next;
}

export async function mergeHudStateAsync(stateFile, patch = {}) {
  if (!stateFile) return applyHudStatePatch(DEFAULT_HUD_PREFERENCES, patch);
  let prev = {};
  try {
    const parsed = JSON.parse(await fs.readFile(stateFile, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      prev = parsed;
    }
  } catch {
    prev = {};
  }
  const next = applyHudStatePatch(prev, patch);
  try {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await writeAtomicAsync(stateFile, `${JSON.stringify(next, null, 2)}\n`);
  } catch {
    // Best-effort state persistence
  }
  return next;
}
